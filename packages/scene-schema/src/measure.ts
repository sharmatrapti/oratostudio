// Text measurement contract (spec 5.1). The renderer page's measureText is the source of truth;
// the server caches its answers. The mock is for unit tests and for layout before a browser
// exists.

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
  /** Fabric's Textbox height: fontSize * 1.13 * (lineHeight * (lines - 1) + 1). */
  height: number
}

export type MeasureFn = (spec: MeasureSpec) => TextMetrics

/**
 * The unit-test and offline measurer: Fabric 7's wrap over a per-character Inter table
 * (layout/fit.ts). Production layout uses the page's measureText through the render host.
 */
export { tableMeasure as mockMeasure } from './layout/fit.js'
