// Text measurement contract (spec 5.1). The renderer page's measureText is the source of truth;
// the server caches its answers. This mock is for unit tests and for layout before a browser
// exists: greedy word wrap with an average glyph width, which Inter at normal tracking is close to.

export interface MeasureSpec {
  text: string
  font: string
  fontSize: number
  weight: number
  /** Available width in px; lines wrap to it. */
  maxWidth: number
  /** Multiplier on fontSize. */
  lineHeight: number
}

export interface TextMetrics {
  lines: number
  /** Widest line in px (at most maxWidth unless a single word is wider). */
  width: number
  /** lines * fontSize * lineHeight */
  height: number
}

export type MeasureFn = (spec: MeasureSpec) => TextMetrics

/** Average advance per glyph as a fraction of font size, per weight bucket. */
const AVG_GLYPH: Array<[maxWeight: number, factor: number]> = [
  [400, 0.5],
  [600, 0.53],
  [900, 0.56],
]

export function glyphFactor(weight: number): number {
  for (const [w, f] of AVG_GLYPH) if (weight <= w) return f
  return 0.56
}

export const mockMeasure: MeasureFn = (spec) => {
  const factor = glyphFactor(spec.weight)
  const charW = spec.fontSize * factor
  const spaceW = charW * 0.6
  const words = spec.text.split(/\s+/).filter(Boolean)
  let lines = 1
  let lineW = 0
  let widest = 0
  for (const word of words) {
    const w = word.length * charW
    const needed = lineW === 0 ? w : lineW + spaceW + w
    if (needed <= spec.maxWidth || lineW === 0) {
      lineW = needed
    } else {
      widest = Math.max(widest, lineW)
      lines++
      lineW = w
    }
  }
  widest = Math.max(widest, lineW)
  return {
    lines,
    width: Math.min(widest, Math.max(spec.maxWidth, widest)),
    height: lines * spec.fontSize * spec.lineHeight,
  }
}
