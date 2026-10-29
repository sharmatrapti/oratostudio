import { Rect } from 'fabric'
import type { ResolvedElement, ResolvedScene } from '@oratostudio/scene-schema'
import type { SceneElement } from './base.js'

/** Default corner radius of a `rounded` shape, in px at 1080 frame height. */
export const ROUNDED_RADIUS = 24

/** `rect` and `rounded` shapes (D12), filling the resolved box. */
export function createShape(el: ResolvedElement, scene: ResolvedScene): SceneElement {
  if (el.type !== 'shape' || el.source.type !== 'shape') {
    throw new Error(`element "${el.id}" is not a resolved shape element`)
  }
  const src = el.source
  const scaleH = scene.settings.height / 1080
  const radius =
    src.shape === 'rounded' ? (src.radius ?? ROUNDED_RADIUS * scaleH) : (src.radius ?? 0)
  const strokeWidth = el.stroke?.width ?? 0
  const rect = new Rect({
    originX: 'left',
    originY: 'top',
    left: el.box.x,
    top: el.box.y,
    // Fabric draws the stroke centred on the edge; shrink so the outer edge is the box.
    width: Math.max(0, el.box.w - strokeWidth),
    height: Math.max(0, el.box.h - strokeWidth),
    rx: radius,
    ry: radius,
    fill: el.fill ?? '#000000',
    stroke: el.stroke?.color ?? null,
    strokeWidth,
    strokeUniform: true,
    objectCaching: false,
    selectable: false,
    evented: false,
    visible: false,
  })
  if (strokeWidth) rect.set({ left: el.box.x + strokeWidth / 2, top: el.box.y + strokeWidth / 2 })
  rect.setCoords()
  return { id: el.id, sceneId: el.sceneId, start: el.start, end: el.end, object: rect }
}
