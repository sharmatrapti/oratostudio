import { Textbox } from 'fabric'
import type { MeasureSpec, TextMetrics } from '@oratostudio/scene-schema'

// Text measurement (spec 07, section 5.1): the page lays each string out in the same Fabric
// Textbox the render draws, so the server's fit decisions use the real font and the real
// wrap. The host caches the answers per spec.

/** Lay `spec` out in a Textbox exactly as the text element does and read its geometry. */
export function measureOne(spec: MeasureSpec): TextMetrics {
  const box = new Textbox(spec.text, {
    originX: 'left',
    originY: 'top',
    width: spec.maxWidth,
    fontFamily: spec.font,
    fontSize: spec.fontSize,
    fontWeight: spec.weight,
    lineHeight: spec.lineHeight,
    strokeWidth: 0,
    objectCaching: false,
  })
  const t = box as unknown as { _textLines: string[][] }
  const lines = t._textLines.length
  let width = 0
  for (let i = 0; i < lines; i++) width = Math.max(width, box.getLineWidth(i))
  return { lines, width, height: box.height }
}

export function measureTexts(specs: MeasureSpec[]): TextMetrics[] {
  return specs.map(measureOne)
}
