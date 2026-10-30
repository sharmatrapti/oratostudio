import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { resolveScene, type ResolvedScene, type Scene } from '@oratostudio/scene-schema'
import { resolveAtSizeWithPage } from './measure.js'
import type { RenderOutcome } from './encode/rung1-webcodecs.js'
import { renderWithLadder } from './ladder.js'
import type { HostProbeResult } from './probe.js'
import type { RenderSession } from './session.js'

// render_video (spec 6.1, 8.3): draft at 480p and 2 Mbit, final at the project size and the
// bitrate for its height. The scene is resolved again at the output size so slots, type scale
// and text fit all follow the frame (words in, pixels out, D4). Audio arrives in WP 1.5.

export type RenderQuality = 'draft' | 'final'

export interface RenderVideoOptions {
  scene: Scene
  out: string
  quality: RenderQuality
  probe: HostProbeResult
  /** Force one rung; default follows the probe. */
  rung?: 1 | 2 | 3
}

export interface RenderVideoResult {
  outcome: RenderOutcome
  attempts: RenderOutcome[]
  width: number
  height: number
  fps: number
  frames: number
  /** Seconds of video. */
  duration: number
  resolved: ResolvedScene
  warnings: string[]
}

/** Output size for a quality: draft scales the short side to 480, final keeps the project size. */
export function outputSize(
  width: number,
  height: number,
  quality: RenderQuality,
): { width: number; height: number } {
  if (quality === 'final') return { width, height }
  const scale = 480 / Math.min(width, height)
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2)
  return { width: even(width), height: even(height) }
}

/** Bitrate ladder from spec 8.3: 2 Mbit draft, 5 at 720p, 8 at 1080p, 40 at 4K. */
export function bitrateFor(height: number, quality: RenderQuality): number {
  if (quality === 'draft') return 2_000_000
  if (height <= 720) return 5_000_000
  if (height <= 1080) return 8_000_000
  return 40_000_000
}

/** Resolve the scene at an explicit frame size, keeping its aspect name for slot lookup. */
export function resolveAtSize(scene: Scene, width: number, height: number): ResolvedScene {
  return resolveScene({ ...scene, settings: { ...scene.settings, width, height } })
}

export async function renderVideo(
  session: RenderSession,
  opts: RenderVideoOptions,
): Promise<RenderVideoResult> {
  const full = resolveScene(opts.scene)
  const size = outputSize(full.settings.width, full.settings.height, opts.quality)
  // Text is fitted with the page's own measurements (spec 5.1, WP 1.4).
  const { resolved } = await resolveAtSizeWithPage(session, opts.scene, size.width, size.height)
  const fps = resolved.settings.fps
  const duration = resolved.duration
  if (duration <= 0) throw new Error('the scene has no length; give a scene a duration')

  const warnings: string[] = []
  if (opts.scene.audio.length > 0 || hasAudioElements(opts.scene)) {
    warnings.push('audio is not mixed yet (WP 1.5); the file has no audio stream')
  }

  mkdirSync(dirname(opts.out), { recursive: true })
  await session.load(resolved)
  // Degradations the page reported for this scene, e.g. a transition on software WebGL.
  warnings.push(...(session.lastLoad?.warnings ?? []))
  const { outcome, attempts } = await renderWithLadder(session, {
    out: opts.out,
    width: size.width,
    height: size.height,
    fps,
    seconds: duration,
    probe: opts.probe,
    bitrate: bitrateFor(size.height, opts.quality),
    ...(opts.rung !== undefined ? { rung: opts.rung } : {}),
    ...(opts.quality === 'draft'
      ? { preset: opts.probe.ffmpeg.nvenc.available ? 'p1' : 'ultrafast' }
      : {}),
  })
  for (const a of attempts) {
    if (!a.ok) warnings.push(`rung ${a.rung} unavailable: ${a.reason}`)
  }
  return {
    outcome,
    attempts,
    width: size.width,
    height: size.height,
    fps,
    frames: Math.round(duration * fps),
    duration,
    resolved,
    warnings,
  }
}

function hasAudioElements(scene: Scene): boolean {
  return scene.scenes.some((s) => s.elements.some((e) => e.type === 'audio'))
}
