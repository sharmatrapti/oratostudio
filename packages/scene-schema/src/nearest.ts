import { SYNONYMS } from './vocabulary.js'

/** Levenshtein edit distance, case-insensitive. */
export function editDistance(a: string, b: string): number {
  a = a.toLowerCase()
  b = b.toLowerCase()
  if (a === b) return 0
  const prev = new Array<number>(b.length + 1)
  const cur = new Array<number>(b.length + 1)
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost)
    }
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j]!
  }
  return prev[b.length]!
}

export interface Nearest {
  value: string
  distance: number
  /** true when the match came from the synonym table, not spelling. */
  synonym: boolean
}

/**
 * The closest valid word for an unknown one: the synonym table first (`bottom -> lower-third`),
 * then edit distance over the options (also matching a word that is a prefix or contains the
 * input, so `corner` suggests `corner-tl`). Always returns something when options is non-empty.
 */
export function nearest(
  word: string,
  options: readonly string[],
  synonyms: Readonly<Record<string, string>> = SYNONYMS,
): Nearest | null {
  if (options.length === 0) return null
  const w = word.trim().toLowerCase()
  const syn = synonyms[w]
  if (syn && options.includes(syn)) return { value: syn, distance: 0, synonym: true }

  let best: Nearest | null = null
  let bestRaw = Infinity
  for (const opt of options) {
    const raw = editDistance(w, opt)
    let d = raw
    const o = opt.toLowerCase()
    // A word that is a prefix or part of an option counts as one step away, but only when the
    // shared part is long enough to mean something (`corner` -> `corner-tl`, not `l` for `xxxl`).
    if (Math.min(w.length, o.length) >= 3 && (o.startsWith(w) || o.includes(w) || w.includes(o))) {
      d = Math.min(d, 1)
    }
    // Ties on the score go to the plain edit distance: `crosfade` -> `crossfade`, not `fade`.
    if (!best || d < best.distance || (d === best.distance && raw < bestRaw)) {
      best = { value: opt, distance: d, synonym: false }
      bestRaw = raw
    }
  }
  // A misspelt synonym (`botom`) still beats a far-away option when it is within two edits.
  for (const [key, target] of Object.entries(synonyms)) {
    if (!options.includes(target)) continue
    const d = editDistance(w, key)
    if (d <= 2 && key.length >= 4 && (!best || d < best.distance)) {
      best = { value: target, distance: d, synonym: true }
    }
  }
  return best
}

/** `slot "bottom" unknown; did you mean "lower-third"?` */
export function unknownWordMessage(
  field: string,
  word: string,
  options: readonly string[],
  synonyms?: Readonly<Record<string, string>>,
): string {
  const n = nearest(word, options, synonyms)
  const hint = n ? `; did you mean "${n.value}"?` : ''
  const all = options.length <= 12 ? ` Valid: ${options.join(', ')}.` : ''
  return `${field} "${word}" unknown${hint}${all}`
}
