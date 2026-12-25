// Where a voice is heard in an audio file (spec 9.3): loudness every 10 ms, a threshold set
// from the clip's own level, short gaps closed and clicks dropped. The ranges are kept in the
// audio asset's meta and decide, frame by frame, whether a lip-synced mouth moves.

export type SpeechRange = [number, number]

const WINDOW = 0.01
/** Heard: within this many dB of the clip's loud parts... */
const BELOW_LOUD_DB = 30
/** ...and never quieter than this, so a silent file has no speech. */
const FLOOR_DB = -50
/** A gap shorter than this is inside a word or between two; the mouth does not stop for it. */
export const MIN_GAP = 0.15
/** Anything shorter is a click, not speech. */
const MIN_SPEECH = 0.05

const db = (rms: number) => 20 * Math.log10(Math.max(rms, 1e-9))
const r3 = (n: number) => Math.round(n * 1000) / 1000

/** Seconds [from, to] of speech in mono samples (-1 to 1), in order. */
export function findSpeech(samples: Float32Array, sampleRate: number): SpeechRange[] {
  const size = Math.max(1, Math.round(sampleRate * WINDOW))
  const levels: number[] = []
  for (let i = 0; i < samples.length; i += size) {
    const end = Math.min(samples.length, i + size)
    let sum = 0
    for (let j = i; j < end; j++) sum += samples[j]! * samples[j]!
    levels.push(db(Math.sqrt(sum / (end - i))))
  }
  if (levels.length === 0) return []
  const loud = [...levels].sort((a, b) => a - b)[Math.floor((levels.length - 1) * 0.95)]!
  const threshold = Math.max(FLOOR_DB, loud - BELOW_LOUD_DB)
  const step = size / sampleRate
  const total = samples.length / sampleRate
  const ranges: SpeechRange[] = []
  levels.forEach((level, i) => {
    if (level < threshold) return
    const from = i * step
    const to = Math.min(total, from + step)
    const last = ranges.at(-1)
    if (last && from - last[1] < MIN_GAP) last[1] = to
    else ranges.push([from, to])
  })
  return ranges.filter(([a, b]) => b - a >= MIN_SPEECH).map(([a, b]) => [r3(a), r3(b)])
}
