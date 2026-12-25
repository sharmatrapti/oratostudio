import { Textbox } from 'fabric'
import type { ResolvedElement, ResolvedScene } from '@oratostudio/scene-schema'
import { splitTextbox } from '../animation/split.js'
import { splitAnchor, type SceneElement } from './base.js'
import { TextPanel } from './panel.js'

/**
 * Text as a Fabric Textbox as wide as its slot frame, wrapped by Fabric with the real font,
 * aligned inside the frame by the resolved anchor. Font size, weight, family and colour come
 * from the resolver (spec 5.1), which measured the text with this page's measureText (the
 * render host) or the Fabric-faithful table mock, so the box and the drawn glyphs agree.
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
  const pad = el.textPanel?.padding ?? 0

  const box = new Textbox(src.text, {
    originX: 'left',
    originY: 'top',
    left: el.frame.x,
    top: el.frame.y,
    // The width the resolver wrapped at (its padding is before `scale`).
    width: Math.max(1, el.frame.w - (2 * pad) / scale),
    fontFamily: layout.font,
    fontSize: layout.fontSize,
    fontWeight: layout.weight,
    lineHeight: layout.lineHeight,
    fill: el.color ?? scene.settings.palette.fg,
    textAlign: src.alignText ?? hz,
    // Without padding or radius the colour is painted line by line; with either, as a panel.
    ...(el.textBackground && !el.textPanel ? { textBackgroundColor: el.textBackground } : {}),
    scaleX: scale,
    scaleY: scale,
    // Fabric's default 1 px stroke offsets the glyphs by half a pixel and widens the box;
    // text has no stroke, so the object box is exactly the resolver's (WP 1.4).
    strokeWidth: 0,
    objectCaching: false,
    selectable: false,
    evented: false,
    visible: false,
  })
  // The resolver's box is the glyph block after anchor, scale, alignTo, nudge and stack
  // (spec 5.1). The Textbox is as wide as the frame and aligns its lines by textAlign, so its
  // left edge is placed where that alignment puts the block on the box.
  const inner = { x: el.box.x + pad, w: el.box.w - 2 * pad }
  const tbW = box.getScaledWidth()
  const align = box.textAlign
  const left =
    align === 'center'
      ? inner.x + inner.w / 2 - tbW / 2
      : align === 'right'
        ? inner.x + inner.w - tbW
        : inner.x
  box.set({ left, top: el.box.y + pad })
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
  if (el.textPanel && el.textBackground) {
    const panel = new TextPanel(el.box, el.textBackground, el.textPanel.radius, split ? null : box)
    if (split) out.backing = panel
    else out.object = panel
  }
  return out
}
