import type { ContactSheetOptions, OverlayOptions, PreviewOptions } from './api.js'
import { capturePng, toBase64 } from './capture.js'
import { drawOverlay } from './overlay.js'
import type { SceneGraph } from './scene.js'

// Previews (spec 6.1 render_frame and render_contact_sheet, WP 1.7). The stage stays at the
// project size, so the scene the page holds is the one the render draws and stays warm across
// previews; each frame is scaled down into a second canvas, the 2D equivalent of a CSS scale
// that can be captured. The sheet lays tiles left to right, top to bottom, each stamped with
// its label (scene id and time).

function overlayAt(graph: SceneGraph, overlay: boolean | OverlayOptions, scale: number): void {
  drawOverlay(graph, { ...(overlay === true ? {} : overlay), scale })
}

function smooth(ctx: CanvasRenderingContext2D): void {
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
}

export async function preview(graph: SceneGraph, opts: PreviewOptions): Promise<string> {
  await graph.seek(opts.t)
  if (opts.overlay) overlayAt(graph, opts.overlay, opts.width / graph.size.width)
  const out = document.createElement('canvas')
  out.width = opts.width
  out.height = opts.height
  const ctx = out.getContext('2d')!
  smooth(ctx)
  ctx.drawImage(graph.element, 0, 0, opts.width, opts.height)
  return toBase64(await capturePng(out))
}

export async function contactSheet(graph: SceneGraph, opts: ContactSheetOptions): Promise<string> {
  const { width: tw, height: th } = opts.tile ?? graph.size
  const scale = tw / graph.size.width
  const n = opts.times.length
  const cols = Math.max(1, Math.min(opts.columns, n))
  const rows = Math.ceil(n / cols)
  const gap = Math.max(2, Math.round(tw / 80))
  const sheet = document.createElement('canvas')
  sheet.width = cols * tw + (cols + 1) * gap
  sheet.height = rows * th + (rows + 1) * gap
  const ctx = sheet.getContext('2d')!
  smooth(ctx)
  ctx.fillStyle = '#16181D'
  ctx.fillRect(0, 0, sheet.width, sheet.height)
  const fontPx = Math.max(10, Math.round(th / 14))
  for (let i = 0; i < n; i++) {
    await graph.seek(opts.times[i]!)
    if (opts.overlay) overlayAt(graph, opts.overlay, scale)
    const x = gap + (i % cols) * (tw + gap)
    const y = gap + Math.floor(i / cols) * (th + gap)
    ctx.drawImage(graph.element, x, y, tw, th)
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
