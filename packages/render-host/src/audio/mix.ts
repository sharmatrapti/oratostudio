import { rm } from 'node:fs/promises'
import type { Stem } from './stems.js'
import { SAMPLE_RATE } from './stems.js'
import { runFfmpeg, runFfmpegCapture } from './run.js'

// The mix (spec 07, section 8.4): every stem delayed to its global start, summed without
// amix's level normalisation, padded or cut to exactly the video's length, and for final
// renders normalised to EBU R128 (-23 LUFS integrated, -2 dBTP, LRA 7). Drafts skip loudnorm.
// Final renders normalise in two passes (WP 1.8): the raw mix is measured with loudnorm, then
// loudnorm runs again with the measured values in linear mode, a single gain for the whole mix.
// Single-pass loudnorm left a 5.8 s voice-over at -22.0 LUFS.

export const LOUDNORM = 'loudnorm=I=-23:TP=-2:LRA=7'

/** What loudnorm's first pass measured (its `print_format=json` output, input side). */
export interface LoudnormMeasure {
  input_i: string
  input_tp: string
  input_lra: string
  input_thresh: string
  target_offset: string
}

/**
 * The second-pass filter. Linear mode keeps one gain only while the target LRA covers the
 * source's, so the target LRA is raised to the measured range when that is wider (speech often
 * is); the integrated target and true-peak ceiling stay.
 */
export function loudnormPass2(m: LoudnormMeasure): string {
  const lra = Math.min(50, Math.max(7, Math.ceil(Number(m.input_lra)) + 1))
  return [
    `loudnorm=I=-23:TP=-2:LRA=${lra}`,
    `measured_I=${m.input_i}`,
    `measured_TP=${m.input_tp}`,
    `measured_LRA=${m.input_lra}`,
    `measured_thresh=${m.input_thresh}`,
    `offset=${m.target_offset}`,
    'linear=true',
  ].join(':')
}

/** Parse loudnorm's JSON block from ffmpeg's stderr. */
export function parseLoudnorm(stderr: string): LoudnormMeasure {
  const start = stderr.lastIndexOf('{')
  const end = stderr.lastIndexOf('}')
  if (start < 0 || end < start)
    throw new Error(`loudnorm measurement not found:\n${stderr.slice(-500)}`)
  return JSON.parse(stderr.slice(start, end + 1)) as LoudnormMeasure
}

const n6 = (v: number) => Number(v.toFixed(6))

/** The ffmpeg arguments of the raw mix (pure; unit-tested). */
export function mixArgs(
  stems: { file: string; start: number }[],
  duration: number,
  outFile: string,
): string[] {
  const inputs = stems.flatMap((s) => ['-i', s.file])
  const parts: string[] = []
  stems.forEach((s, i) => {
    const ms = Math.max(0, Math.round(s.start * 1000))
    parts.push(`[${i}:a]adelay=delays=${ms}:all=1[d${i}]`)
  })
  const labels = stems.map((_, i) => `[d${i}]`).join('')
  const tail = [
    `amix=inputs=${stems.length}:duration=longest:normalize=0`,
    `apad=whole_dur=${n6(duration)}`,
    `atrim=end=${n6(duration)}`,
    `aresample=${SAMPLE_RATE}`,
  ].join(',')
  parts.push(`${labels}${tail}[mix]`)
  return [
    ...inputs,
    '-filter_complex',
    parts.join(';'),
    '-map',
    '[mix]',
    '-ac',
    '2',
    '-ar',
    String(SAMPLE_RATE),
    '-c:a',
    'flac',
    outFile,
  ]
}

export async function mixStems(
  ffmpeg: string,
  stems: Stem[],
  duration: number,
  normalize: boolean,
  outFile: string,
): Promise<void> {
  if (stems.length === 0) throw new Error('nothing to mix')
  const placed = stems.map((s) => ({ file: s.file, start: s.source.start }))
  if (!normalize) {
    await runFfmpeg(ffmpeg, mixArgs(placed, duration, outFile))
    return
  }
  const raw = outFile.replace(/(\.\w+)?$/, '.raw.flac')
  try {
    await runFfmpeg(ffmpeg, mixArgs(placed, duration, raw))
    const measured = parseLoudnorm(
      await runFfmpegCapture(ffmpeg, [
        '-i',
        raw,
        '-af',
        `${LOUDNORM}:print_format=json`,
        '-f',
        'null',
        '-',
      ]),
    )
    await runFfmpeg(ffmpeg, [
      '-i',
      raw,
      '-af',
      `${loudnormPass2(measured)},aresample=${SAMPLE_RATE}`,
      '-ac',
      '2',
      '-c:a',
      'flac',
      outFile,
    ])
  } finally {
    await rm(raw, { force: true })
  }
}

export interface Loudness {
  /** Integrated loudness, LUFS. */
  integrated: number
  /** Loudness range, LU. */
  range: number
  /** True peak, dBTP. */
  truePeak: number
}

/** EBU R128 measurement of a file's audio with ffmpeg's ebur128 filter. */
export async function measureLoudness(ffmpeg: string, file: string): Promise<Loudness> {
  const stderr = await runFfmpegCapture(ffmpeg, [
    '-i',
    file,
    '-vn',
    '-af',
    'ebur128=peak=true',
    '-f',
    'null',
    '-',
  ])
  const summary = stderr.slice(stderr.lastIndexOf('Summary:'))
  const num = (re: RegExp) => {
    const m = re.exec(summary)
    if (!m) throw new Error(`ebur128 summary not found:\n${summary.slice(0, 500)}`)
    return Number(m[1])
  }
  return {
    integrated: num(/I:\s+(-?[\d.]+|-inf) LUFS/),
    range: num(/LRA:\s+(-?[\d.]+) LU/),
    truePeak: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/),
  }
}
