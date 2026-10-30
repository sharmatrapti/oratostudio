import type { Stem } from './stems.js'
import { SAMPLE_RATE } from './stems.js'
import { runFfmpeg, runFfmpegCapture } from './run.js'

// The mix (spec 07, section 8.4): every stem delayed to its global start, summed without
// amix's level normalisation, padded or cut to exactly the video's length, and for final
// renders normalised to EBU R128 (-23 LUFS integrated, -2 dBTP, LRA 7). Drafts skip loudnorm.

export const LOUDNORM = 'loudnorm=I=-23:TP=-2:LRA=7'

const n6 = (v: number) => Number(v.toFixed(6))

/** The ffmpeg arguments of the mix (pure; unit-tested). */
export function mixArgs(
  stems: { file: string; start: number }[],
  duration: number,
  normalize: boolean,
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
    ...(normalize ? [LOUDNORM] : []),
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
  await runFfmpeg(
    ffmpeg,
    mixArgs(
      stems.map((s) => ({ file: s.file, start: s.source.start })),
      duration,
      normalize,
      outFile,
    ),
  )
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
