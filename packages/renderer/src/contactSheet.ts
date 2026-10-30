import type { ContactSheetOptions } from './api.js'
import { capturePng, toBase64 } from './capture.js'
import { drawOverlay } from './overlay.js'
import type { SceneGraph } from './scene.js'

// Contact sheet (spec 6.1 render_contact_sheet): the stage drawn at each time into one second
// canvas, tiles left to right, top to bottom, each stamped with its label (time and scene id).
// The stage keeps its size; the host resolves the scene at the tile size first.

export async function contactSheet(graph: SceneGraph, opts: ContactSheetOptions): Promise<string> {
  const { width: tw, height: th } = graph.size
  const n = opts.times.length
  const cols = Math.max(1, Math.min(opts.columns, n))
  const rows = Math.ceil(n / cols)
  const gap = Math.max(2, Math.round(tw / 80))
  const sheet = document.createElement('canvas')
  sheet.width = cols * tw + (cols + 1) * gap
  sheet.height = rows * th + (rows + 1) * gap
  const ctx = sheet.getContext('2d')!
  ctx.fillStyle = '#16181D'
  ctx.fillRect(0, 0, sheet.width, sheet.height)
  const fontPx = Math.max(10, Math.round(th / 14))
  for (let i = 0; i < n; i++) {
    await graph.seek(opts.times[i]!)
    if (opts.overlay) drawOverlay(graph, opts.overlay === true ? {} : opts.overlay)
    const x = gap + (i % cols) * (tw + gap)
    const y = gap + Math.floor(i / cols) * (th + gap)
    ctx.drawImage(graph.element, x, y)
    const label = opts.labels[i] ?? ''
    if (label) {
      ctx.font = `600 ${fontPx}px Inter, sans-serif`
      ctx.textBaseline = 'middle'
      const pad = Math.round(fontPx * 0.4)
      const w = ctx.measureText(label).width + 2 * pad
      const h = fontPx + 2 * pad
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)'
      ctx.fillRect(x + pad, y + th - h - pad, w, h)
      ctx.fillStyle = '#FFFFFF'
      ctx.fillText(label, x + 2 * pad, y + th - pad - h / 2)
    }
  }
  return toBase64(await capturePng(sheet))
}
