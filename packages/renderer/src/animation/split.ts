import { FabricText, type Textbox } from 'fabric'

/** The Fabric text internals the split reads: wrapped lines, line offsets, the font string. */
interface TextInternals {
  _textLines: string[][]
  _getLineLeftOffset(lineIndex: number): number
  _getFontDeclaration(): string
}

let measureCtx: CanvasRenderingContext2D | null = null

/**
 * Split text (spec 3.3): one Fabric text per word or letter, placed exactly where the wrapped
 * Textbox draws that run, so the fragments at rest render the same pixels as the whole (the
 * browser test checks that). The Textbox itself is kept for geometry and never drawn.
 * Whitespace makes no fragment; a word is a run of non-space graphemes on one line.
 *
 * A run's x is the browser's own `measureText` of the graphemes before it, at the real font
 * size: an unstyled line is drawn by Fabric with one `fillText`, and the browser's glyph
 * advances at 24 px differ from Fabric's per-glyph boxes (cached at 400 px and scaled) by a
 * few percent, so those boxes would place every word a little too far left.
 */
export function splitTextbox(box: Textbox, by: 'word' | 'letter'): FabricText[] {
  const t = box as unknown as Textbox & TextInternals
  measureCtx ??= document.createElement('canvas').getContext('2d')
  const ctx = measureCtx!
  ctx.font = t._getFontDeclaration()
  const fragments: FabricText[] = []
  let lineTop = 0
  for (let i = 0; i < t._textLines.length; i++) {
    const graphemes = t._textLines[i]!
    const lineLeft = t._getLineLeftOffset(i)
    for (const [s, e] of runs(graphemes, by)) {
      const text = graphemes.slice(s, e).join('')
      const x = ctx.measureText(graphemes.slice(0, s).join('')).width
      fragments.push(
        new FabricText(text, {
          originX: 'left',
          originY: 'top',
          left: box.left + (lineLeft + x) * box.scaleX,
          top: box.top + lineTop * box.scaleY,
          scaleX: box.scaleX,
          scaleY: box.scaleY,
          fontFamily: box.fontFamily,
          fontSize: box.fontSize,
          fontWeight: box.fontWeight,
          fontStyle: box.fontStyle,
          lineHeight: box.lineHeight,
          charSpacing: box.charSpacing,
          fill: box.fill,
          textBackgroundColor: box.textBackgroundColor,
          strokeWidth: box.strokeWidth,
          objectCaching: false,
          selectable: false,
          evented: false,
          visible: false,
        }),
      )
    }
    lineTop += box.getHeightOfLine(i)
  }
  return fragments
}

/** Index ranges [start, end) of the fragments in one line of graphemes. */
export function runs(graphemes: readonly string[], by: 'word' | 'letter'): [number, number][] {
  const out: [number, number][] = []
  if (by === 'letter') {
    graphemes.forEach((g, j) => {
      if (g.trim()) out.push([j, j + 1])
    })
    return out
  }
  let start = -1
  graphemes.forEach((g, j) => {
    if (g.trim()) {
      if (start < 0) start = j
    } else if (start >= 0) {
      out.push([start, j])
      start = -1
    }
  })
  if (start >= 0) out.push([start, graphemes.length])
  return out
}
