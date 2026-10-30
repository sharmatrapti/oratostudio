// Text fit (spec 07, section 5.1). The fitter steps a text down from its role size towards the
// role minimum until it fits its frame and its maxLines, then reports overflow. Measurement is
// pluggable: the render page's Fabric Textbox in production (cached by the host), and in unit
// tests `tableMeasure`, which applies Fabric 7's own wrap algorithm to a per-character advance
// table of the bundled Inter measured once in the page (scripts/gen-inter-metrics.mjs).
import metrics from './inter-metrics.json'
import type { MeasureFn, MeasureSpec, TextMetrics } from '../measure.js'

/** Fabric's line box: `fontSize * lineHeight * 1.13`, the last line without lineHeight. */
export const FABRIC_FONT_SIZE_MULT = 1.13

export function textHeight(lines: number, fontSize: number, lineHeight: number): number {
  return fontSize * FABRIC_FONT_SIZE_MULT * (lineHeight * (lines - 1) + 1)
}

type Table = Record<string, number>
const WEIGHTS = metrics.weights as unknown as Record<string, Table>
const KERNING = metrics.kerning as unknown as Record<string, Table>
const keysOf = (o: object) =>
  Object.keys(o)
    .map(Number)
    .sort((a, b) => a - b)
const WEIGHT_KEYS = keysOf(WEIGHTS)
const KERNING_KEYS = keysOf(KERNING)

function nearestKey(keys: number[], weight: number): string {
  let best = keys[0]!
  for (const w of keys) if (Math.abs(w - weight) < Math.abs(best - weight)) best = w
  return String(best)
}

interface Font {
  adv: Table
  kern: Table
}

function fontFor(weight: number): Font {
  return {
    adv: WEIGHTS[nearestKey(WEIGHT_KEYS, weight)]!,
    kern: KERNING[nearestKey(KERNING_KEYS, weight)]!,
  }
}

const FALLBACK = new Map<Table, number>()
/** Advance of a character missing from the table: the mean of the lowercase letters. */
function fallback(t: Table): number {
  let f = FALLBACK.get(t)
  if (f === undefined) {
    const lower = 'abcdefghijklmnopqrstuvwxyz'.split('').map((c) => t[c] ?? 500)
    f = lower.reduce((a, b) => a + b, 0) / lower.length
    FALLBACK.set(t, f)
  }
  return f
}

/** Width of a run of graphemes with pair kerning, as Fabric's kernedWidth sums it. */
function advance(chars: string[], f: Font, fontSize: number): number {
  let w = 0
  let prev: string | undefined
  for (const ch of chars) {
    w += f.adv[ch] ?? fallback(f.adv)
    if (prev !== undefined) w += f.kern[prev + ch] ?? 0
    prev = ch
  }
  return (w * fontSize) / 1000
}

/**
 * Fabric 7 `Textbox._wrapLine`, per hard line: words split on single spaces, tabs and CRs and
 * measured with kerning inside the word; the infix space unkerned; the wrap width is the
 * larger of the box width and the widest word anywhere in the text. A line's width is then
 * measured over all its graphemes, kerning across spaces included (Fabric's getLineWidth).
 */
export const tableMeasure: MeasureFn = (spec: MeasureSpec): TextMetrics => {
  const f = fontFor(spec.weight)
  const space = advance([' '], f, spec.fontSize)
  const words = spec.text.split(/\r?\n/).map((line) =>
    line.split(/[ \t\r]/).map((w) => {
      const chars = [...w]
      return { chars, width: advance(chars, f, spec.fontSize) }
    }),
  )
  let largest = 0
  for (const line of words) for (const word of line) largest = Math.max(largest, word.width)
  const maxWidth = Math.max(spec.maxWidth, largest)
  const lines: string[][] = []
  for (const line of words) {
    let lineWidth = 0
    let current: string[] = []
    let started = true
    for (const word of line) {
      lineWidth += (started ? 0 : space) + word.width
      if (lineWidth > maxWidth && !started) {
        lines.push(current)
        current = []
        lineWidth = word.width
        started = true
      }
      if (!started) current.push(' ')
      current.push(...word.chars)
      started = false
    }
    lines.push(current)
  }
  let widest = 0
  for (const l of lines) widest = Math.max(widest, advance(l, f, spec.fontSize))
  return {
    lines: lines.length,
    width: widest,
    height: textHeight(lines.length, spec.fontSize, spec.lineHeight),
  }
}

/** Every font size the fitter may try, from `start` down to `min` (0.92 steps). */
export function fitLadder(start: number, min: number): number[] {
  const out = [start]
  let f = start
  const floor = Math.min(start, min)
  while (f > floor) {
    f = Math.max(floor, f * 0.92)
    out.push(f)
  }
  return out
}

export interface FitInput {
  text: string
  font: string
  weight: number
  lineHeight: number
  /** Role size (or the element's size) in px at the frame. */
  fontSize: number
  /** The role minimum in px at the frame. */
  minFontSize: number
  maxWidth: number
  maxHeight: number
  maxLines?: number
}

export interface FitResult {
  fontSize: number
  lines: number
  width: number
  height: number
  overflow: boolean
  /** When overflowing: the lines that fit (maxLines, or by height) at the minimum size. */
  linesAllowed: number
}

/** Shrink-then-wrap (FR-9): the first ladder size that fits, else the minimum with overflow. */
export function fitText(input: FitInput, measure: MeasureFn): FitResult {
  const spec = (fontSize: number): MeasureSpec => ({
    text: input.text,
    font: input.font,
    fontSize,
    weight: input.weight,
    maxWidth: input.maxWidth,
    lineHeight: input.lineHeight,
  })
  const fits = (m: TextMetrics) =>
    m.height <= input.maxHeight + 0.5 &&
    (input.maxLines === undefined || m.lines <= input.maxLines) &&
    m.width <= input.maxWidth + 0.5
  let fontSize = input.fontSize
  let m = measure(spec(fontSize))
  for (const size of fitLadder(input.fontSize, input.minFontSize).slice(1)) {
    if (fits(m)) break
    fontSize = size
    m = measure(spec(fontSize))
  }
  const overflow = !fits(m)
  const byHeight = Math.max(
    1,
    Math.floor(
      (input.maxHeight / (fontSize * FABRIC_FONT_SIZE_MULT) - 1) / input.lineHeight + 1 + 1e-9,
    ),
  )
  return {
    fontSize,
    lines: m.lines,
    width: m.width,
    height: m.height,
    overflow,
    linesAllowed: Math.min(input.maxLines ?? Infinity, byHeight),
  }
}
