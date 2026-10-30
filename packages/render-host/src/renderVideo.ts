import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { resolveScene, type ResolvedScene, type Scene } from '@oratostudio/scene-schema'
import { audioSources, ensureStem, type Stem } from './audio/stems.js'
import { mixStems } from './audio/mix.js'
import { muxAudio } from './audio/mux.js'
import { findFfmpeg, findFfprobe } from './ffmpeg.js'
import { hasAudioStream } from './mediaInfo.js'
import { resolveAtSizeWithPage } from './measure.js'
import { assetsDir } from './session.js'
import type { RenderOutcome } from './encode/rung1-webcodecs.js'
import { renderWithLadder } from './ladder.js'
import type { HostProbeResult } from './probe.js'
import type { RenderSession } from './session.js'

// render_video (spec 6.1, 8.3): draft at 480p and 2 Mbit, final at the project size and the
// bitrate for its height. The scene is resolved again at the output size so slots, type scale
// and text fit all follow the frame (words in, pixels out, D4). Audio (WP 1.5, spec 8.4): stems
// and the mix run in parallel with the frame loop; the video is then muxed with the mix,
// loudness-normalised on final renders only.

export type RenderQuality = 'draft' | 'final'

export interface RenderVideoOptions {
  scene: Scene
  out: string
  quality: RenderQuality
  probe: HostProbeResult
  /** Force one rung; default follows the probe. */
  rung?: 1 | 2 | 3
  /** The project folder: media paths resolve against it and stems are cached in renders/stems. */
  projectDir?: string
}

export interface AudioReport {
  /** Sounding sources mixed (audio elements, project tracks, videos with sound). */
  sources: number
  /** Stems taken from the cache. */
  cachedStems: number
  normalized: boolean
  /** Wall-clock ms of stems + mix (in parallel with the frames). */
  ms: number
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
  /** The output file (video and, when the scene sounds, its audio). */
  file: string
  /** Null when the scene has nothing to hear. */
  audio: AudioReport | null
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
  mkdirSync(dirname(opts.out), { recursive: true })

  // Audio job, started before the frame loop and awaited after it (spec 8.4).
  const audioJob = startAudio(resolved, opts, warnings)
  // Spec 6.4: everything is written under .part names and renamed only on success.
  const partOut = withSuffix(opts.out, '.part')
  const videoOut = audioJob ? withSuffix(opts.out, '.noaudio.part') : partOut

  await session.load(resolved)
  // Degradations the page reported for this scene, e.g. a transition on software WebGL.
  warnings.push(...(session.lastLoad?.warnings ?? []))
  const ladder = await renderWithLadder(session, {
    out: videoOut,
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
  let { outcome } = ladder
  const { attempts } = ladder
  for (const a of attempts) {
    if (!a.ok) warnings.push(`rung ${a.rung} unavailable: ${a.reason}`)
  }

  let audio: AudioReport | null = null
  if (audioJob) {
    const mixed = await audioJob
    if (outcome.ok) {
      if (mixed.ok) {
        try {
          await muxAudio(findFfmpeg().path, videoOut, mixed.file, partOut)
          audio = mixed.report
        } catch (e) {
          warnings.push(`audio mux failed, the video has no sound: ${message(e)}`)
          renameSync(videoOut, partOut)
        }
      } else {
        warnings.push(`audio failed, the video has no sound: ${mixed.error}`)
        renameSync(videoOut, partOut)
      }
    }
    if (videoOut !== partOut && existsSync(videoOut)) rmSync(videoOut, { force: true })
    if (mixed.ok) rmSync(mixed.file, { force: true })
  }
  if (outcome.ok) {
    renameSync(partOut, opts.out)
    outcome = { ...outcome, file: opts.out }
  } else if (existsSync(partOut)) {
    rmSync(partOut, { force: true })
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
    file: opts.out,
    audio,
  }
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** `out.mp4` -> `out.noaudio.mp4` (same container, so the ladder picks the same muxer). */
function withSuffix(file: string, suffix: string): string {
  const ext = extname(file)
  return file.slice(0, file.length - ext.length) + suffix + ext
}

type AudioResult = { ok: true; file: string; report: AudioReport } | { ok: false; error: string }

/**
 * Collect the sounding sources, build or reuse their stems and mix them; null when the scene
 * has nothing to hear. Never rejects: a failure comes back as `{ ok: false }`.
 */
function startAudio(
  resolved: ResolvedScene,
  opts: RenderVideoOptions,
  warnings: string[],
): Promise<AudioResult> | null {
  if (
    resolved.audio.length === 0 &&
    !resolved.scenes.some((s) => s.elements.some((e) => e.type === 'video'))
  ) {
    return null
  }
  if (!opts.projectDir) {
    if (resolved.audio.length > 0)
      warnings.push('audio skipped: no project folder to read media from')
    return null
  }
  const projectDir = opts.projectDir
  const ffprobe = findFfprobe().path
  const sources = audioSources(resolved, projectDir, assetsDir(), (f) => hasAudioStream(ffprobe, f))
  if (sources.length === 0) return null
  const ffmpeg = findFfmpeg().path
  const stemsDir = join(projectDir, 'renders', 'stems')
  const normalize = opts.quality === 'final'
  const mixFile = withSuffix(opts.out, '.mix').replace(/\.[^.]+$/, '.flac')
  const t0 = performance.now()
  return (async (): Promise<AudioResult> => {
    try {
      const stems: Stem[] = await Promise.all(
        sources.map((src) => ensureStem(ffmpeg, src, stemsDir)),
      )
      await mixStems(ffmpeg, stems, resolved.duration, normalize, mixFile)
      return {
        ok: true,
        file: mixFile,
        report: {
          sources: stems.length,
          cachedStems: stems.filter((st) => st.cached).length,
          normalized: normalize,
          ms: Math.round(performance.now() - t0),
        },
      }
    } catch (e) {
      return { ok: false, error: message(e) }
    }
  })()
}
