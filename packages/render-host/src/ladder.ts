import { findFfmpeg } from './ffmpeg.js'
import { renderWebCodecs, type RenderOutcome } from './encode/rung1-webcodecs.js'
import { renderRawFfmpeg } from './encode/rung3-ffmpeg.js'
import type { HostProbeResult } from './probe.js'
import type { RenderSession } from './session.js'

export interface LadderOptions {
  out: string
  width: number
  height: number
  fps: number
  seconds: number
  /** Force one rung; default follows the probe. */
  rung?: 1 | 2 | 3
  /** For rung 3: use NVENC when the probe said it works. */
  probe?: HostProbeResult
  preset?: string
  bitrate?: number
}

/** Render the current scene through one rung of the ladder (D6). */
export async function renderThroughRung(
  session: RenderSession,
  rung: 1 | 2 | 3,
  opts: LadderOptions,
): Promise<RenderOutcome> {
  const common = {
    out: opts.out,
    width: opts.width,
    height: opts.height,
    fps: opts.fps,
    seconds: opts.seconds,
  }
  if (rung === 1 || rung === 2) {
    return renderWebCodecs(session.page, {
      ...common,
      hardware: rung === 1,
      ...(opts.bitrate !== undefined ? { bitrate: opts.bitrate } : {}),
    })
  }
  const ffmpeg = findFfmpeg().path
  const nvenc = opts.probe?.ffmpeg.nvenc.available ?? false
  return renderRawFfmpeg(session.page, {
    ...common,
    ffmpeg,
    encoder: nvenc ? 'h264_nvenc' : 'libx264',
    ...(opts.preset !== undefined ? { preset: opts.preset } : {}),
    ...(opts.bitrate !== undefined ? { bitrate: opts.bitrate } : {}),
  })
}

/** Walk the ladder from the probe's default rung down until one rung produces a file. */
export async function renderWithLadder(
  session: RenderSession,
  opts: LadderOptions & { probe: HostProbeResult },
): Promise<{ outcome: RenderOutcome; attempts: RenderOutcome[] }> {
  const start = opts.rung ?? opts.probe.defaultRung
  const attempts: RenderOutcome[] = []
  for (let rung = start; rung <= 3; rung++) {
    const outcome = await renderThroughRung(session, rung as 1 | 2 | 3, opts)
    attempts.push(outcome)
    if (outcome.ok) return { outcome, attempts }
  }
  return { outcome: attempts[attempts.length - 1]!, attempts }
}
