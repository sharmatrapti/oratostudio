import type { OverlayOptions } from './api.js'
import type { SceneGraph } from './scene.js'

// Layout guides (spec 07, section 5; WP 1.4): drawn over the current frame on the stage's 2D
// context after a seek, never part of a render. `render_frame` (WP 1.6) captures them on
// request so Claude can see slots, safe areas and element boxes.

const SAFE_PCT = 5
const TITLE_SAFE_PCT = 10
const GUIDE = 'rgba(255, 255, 255, 0.55)'
const SAFE = 'rgba(80, 220, 120, 0.9)'
const TITLE_SAFE = 'rgba(250, 210, 60, 0.9)'
const SLOT = 'rgba(120, 180, 255, 0.75)'
const BOX = 'rgba(0, 230, 255, 0.95)'
const WARN = 'rgba(255, 70, 70, 1)'

export function drawOverlay(graph: SceneGraph, opts: OverlayOptions): void {
  const scene = graph.resolved
  if (!scene) return
  const { width: w, height: h } = graph.size
  const ctx = graph.element.getContext('2d')!
  const u = h / 1080
  const highlight = new Set(opts.highlight ?? [])
  // Thinnest line: one pixel of the image as shown, so guides survive a scaled-down preview.
  const px = 1 / (opts.scale ?? 1)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.filter = 'none'
  ctx.font = `600 ${Math.round(18 * u)}px Inter, sans-serif`
  ctx.textBaseline = 'top'

  if (opts.thirds !== false) {
    ctx.strokeStyle = GUIDE
    ctx.lineWidth = Math.max(px, u)
    ctx.setLineDash([8 * u, 8 * u])
    ctx.beginPath()
    for (const f of [1 / 3, 2 / 3]) {
      ctx.moveTo(w * f, 0)
      ctx.lineTo(w * f, h)
      ctx.moveTo(0, h * f)
      ctx.lineTo(w, h * f)
    }
    ctx.stroke()
    ctx.setLineDash([])
  }

  if (opts.safe !== false) {
    ctx.lineWidth = Math.max(px, 2 * u)
    for (const [pct, colour] of [
      [SAFE_PCT, SAFE],
      [TITLE_SAFE_PCT, TITLE_SAFE],
    ] as const) {
      ctx.strokeStyle = colour
      const x = (w * pct) / 100
      const y = (h * pct) / 100
      ctx.strokeRect(x, y, w - 2 * x, h - 2 * y)
    }
  }

  if (opts.slots !== false) {
    ctx.strokeStyle = SLOT
    ctx.fillStyle = SLOT
    ctx.lineWidth = Math.max(px, u)
    ctx.setLineDash([4 * u, 4 * u])
    for (const [name, s] of Object.entries(scene.slots)) {
      if (name === 'full-bleed') continue
      ctx.strokeRect(s.x, s.y, s.w, s.h)
      ctx.fillText(name, s.x + 4 * u, s.y + 4 * u)
    }
    ctx.setLineDash([])
  }

  if (opts.boxes !== false) {
    ctx.lineWidth = Math.max(px, 2 * u)
    // The resolver's boxes (what the linter checks), for the elements visible at this seek.
    const visible = new Set(
      graph
        .elements()
        .filter((e) => e.visible)
        .map((e) => e.id),
    )
    const boxes = scene.scenes.flatMap((sec) =>
      sec.elements.filter((e) => visible.has(e.id)).map((e) => ({ id: e.id, ...e.box })),
    )
    for (const b of boxes) {
      const colour = highlight.has(b.id) ? WARN : BOX
      ctx.strokeStyle = colour
      ctx.strokeRect(b.x, b.y, b.w, b.h)
      const label = b.id
      const tw = ctx.measureText(label).width + 8 * u
      const th = 24 * u
      const ly = b.y - th >= 0 ? b.y - th : b.y
      ctx.fillStyle = colour
      ctx.fillRect(b.x, ly, tw, th)
      ctx.fillStyle = '#000'
      ctx.fillText(label, b.x + 4 * u, ly + 3 * u)
    }
  }
  ctx.restore()
}
