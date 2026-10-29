import type { Transition2d } from '@oratostudio/scene-schema'

/**
 * Scene-boundary effects in plain 2D canvas (spec 07, section 7): `cut` and `fade` always,
 * and the equivalents of the WebGL crossfade and wipes when WebGL is software or missing.
 * Each draws `from` and `to` (full frames of the outgoing and incoming scene at the same t)
 * into `ctx` at progress p in [0, 1). The wipes and the crossfade match the gl-transitions
 * shaders `wipeLeft`, `wipeRight`, `wipeUp`, `wipeDown` and `fade` (the browser test compares
 * the two paths).
 */
export function composite2d(
  ctx: CanvasRenderingContext2D,
  kind: Transition2d,
  from: CanvasImageSource,
  to: CanvasImageSource,
  p: number,
  size: { width: number; height: number },
  /** Colour faded through by `fade`; '' (transparent output) fades through transparency. */
  background: string,
): void {
  const { width: w, height: h } = size
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.filter = 'none'
  ctx.clearRect(0, 0, w, h)
  switch (kind) {
    case 'cut':
      ctx.drawImage(p < 0.5 ? from : to, 0, 0)
      break
    case 'crossfade':
      ctx.drawImage(from, 0, 0)
      ctx.globalAlpha = p
      ctx.drawImage(to, 0, 0)
      break
    case 'fade':
      if (background) {
        ctx.fillStyle = background
        ctx.fillRect(0, 0, w, h)
      }
      ctx.globalAlpha = p < 0.5 ? 1 - 2 * p : 2 * p - 1
      ctx.drawImage(p < 0.5 ? from : to, 0, 0)
      break
    default: {
      ctx.drawImage(from, 0, 0)
      const r = wipeRect(kind, p, w, h)
      ctx.beginPath()
      ctx.rect(r.x, r.y, r.w, r.h)
      ctx.clip()
      ctx.drawImage(to, 0, 0)
    }
  }
  ctx.restore()
}

/** The part of the frame already showing the incoming scene, in whole pixels. */
export function wipeRect(
  kind: 'wipe-left' | 'wipe-right' | 'wipe-up' | 'wipe-down',
  p: number,
  w: number,
  h: number,
): { x: number; y: number; w: number; h: number } {
  switch (kind) {
    case 'wipe-left': {
      const x = Math.round(w * (1 - p))
      return { x, y: 0, w: w - x, h }
    }
    case 'wipe-right':
      return { x: 0, y: 0, w: Math.round(w * p), h }
    case 'wipe-up': {
      const y = Math.round(h * (1 - p))
      return { x: 0, y, w, h: h - y }
    }
    case 'wipe-down':
      return { x: 0, y: 0, w, h: Math.round(h * p) }
  }
}
