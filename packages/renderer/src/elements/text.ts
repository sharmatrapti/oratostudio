import { Textbox } from 'fabric'
import type { ResolvedElement, ResolvedScene } from '@oratostudio/scene-schema'
import { splitTextbox } from '../animation/split.js'
import { anchoredPosition, nudgePx, splitAnchor, type SceneElement } from './base.js'

/**
 * Text as a Fabric Textbox as wide as its slot frame, wrapped by Fabric with the real font,
 * aligned inside the frame by the resolved anchor. Font size, weight, family and colour come
 * from the resolver (spec 5.1); the line count the resolver guessed is not used here, the
 * page's own wrap is the source of truth and WP 1.4 feeds it back through measureText.
 * When an animation asks for a split, the drawn objects are one text per word or letter
 * (spec 3.3); the first split found applies to every animation of the element.
 */
export function createText(el: ResolvedElement, scene: ResolvedScene): SceneElement {
  if (el.type !== 'text' || !el.text || el.source.type !== 'text') {
    throw new Error(`element "${el.id}" is not a resolved text element`)
  }
  const layout = el.text
  const src = el.source
  const scale = src.placement.scale ?? 1
  const { h: hz } = splitAnchor(el.anchor)

  const box = new Textbox(src.text, {
    originX: 'left',
    originY: 'top',
    left: el.frame.x,
    top: el.frame.y,
    width: el.frame.w,
    fontFamily: layout.font,
    fontSize: layout.fontSize,
    fontWeight: layout.weight,
    lineHeight: layout.lineHeight,
    fill: el.color ?? scene.settings.palette.fg,
    textAlign: src.alignText ?? hz,
    // Spec 3.2 text background: colour now; padding and radius with the layout work in WP 1.4.
    ...(el.textBackground ? { textBackgroundColor: el.textBackground } : {}),
    scaleX: scale,
    scaleY: scale,
    objectCaching: false,
    selectable: false,
    evented: false,
    visible: false,
  })
  const pos = anchoredPosition(
    el,
    box.getScaledWidth(),
    box.getScaledHeight(),
    nudgePx(el, scene.settings.width, scene.settings.height),
  )
  box.set(pos)
  box.setCoords()

  const out: SceneElement = {
    id: el.id,
    sceneId: el.sceneId,
    start: el.start,
    end: el.end,
    object: box,
  }
  const split = src.animations?.find((a) => a.split)?.split
  if (split) out.parts = splitTextbox(box, split.by)
  return out
}
