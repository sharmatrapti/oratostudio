import type { FabricImage, FabricObject } from 'fabric'
import type { ResolvedElement } from '@oratostudio/scene-schema'
import type { ElementAnimator } from '../animation/compile.js'

/** One drawn element of the scene graph: a Fabric object plus its global time window. */
export interface SceneElement {
  id: string
  sceneId: string
  /** Global seconds. */
  start: number
  end: number
  /** The element's object: drawn, unless `parts` replace it (split text). */
  object: FabricObject
  /** The objects actually drawn when they are not `[object]`: text fragments (WP 1.2). */
  parts?: FabricObject[]
  /** Drawn under the parts and animated whole, not as one of them: a split text's panel. */
  backing?: FabricObject
  /** Set by the scene graph on every seek. */
  visible?: boolean
  /** The element's compiled animations, if any (WP 1.2). */
  animator?: ElementAnimator
  /** Per-frame update for elements with their own clock (video, characters). */
  updateAtTime?(t: number): Promise<void>
  /** Pixels to the right of its place at `t`, on top of any animation: a character walking (WP 2.14). */
  shiftAt?(t: number): number
  /** Where the object rests without a shift; set by the scene graph. */
  restLeft?: number
  /** How the element gets its video frames (WP 2.11). */
  frames?(): 'decode' | 'seek'
  /** Let go of decoders and files when another scene is loaded. */
  dispose?(): void
}

/** The Fabric objects the canvas draws for an element. */
export function drawnObjects(el: SceneElement): FabricObject[] {
  const drawn = el.parts ?? [el.object]
  return el.backing ? [el.backing, ...drawn] : drawn
}

export interface Anchoring {
  v: 'top' | 'center' | 'bottom'
  h: 'left' | 'center' | 'right'
}

export function splitAnchor(anchor: ResolvedElement['anchor']): Anchoring {
  if (anchor === 'center') return { v: 'center', h: 'center' }
  const [v, h] = anchor.split('-') as [Anchoring['v'], Anchoring['h']]
  return { v, h }
}

function pctOrPx(v: number | string | undefined, total: number): number {
  if (v === undefined) return 0
  if (typeof v === 'number') return v
  return (parseFloat(v) / 100) * total
}

/** The nudge of an element's placement in pixels, from the percentages in scene.json. */
export function nudgePx(
  el: ResolvedElement,
  width: number,
  height: number,
): { x: number; y: number } {
  const n = el.source.placement.nudge
  return { x: pctOrPx(n?.x, width), y: pctOrPx(n?.y, height) }
}

/**
 * Place an object of scaled size (w, h) inside the element's frame by anchor, plus nudge.
 * Every object uses origin top-left (Fabric 7 defaults to center; set explicitly, D15).
 */
export function anchoredPosition(
  el: ResolvedElement,
  w: number,
  h: number,
  nudge: { x: number; y: number },
): { left: number; top: number } {
  const { v, h: hz } = splitAnchor(el.anchor)
  const f = el.frame
  const left = hz === 'left' ? f.x : hz === 'right' ? f.x + f.w - w : f.x + (f.w - w) / 2
  const top = v === 'top' ? f.y : v === 'bottom' ? f.y + f.h - h : f.y + (f.h - h) / 2
  return { left: left + nudge.x, top: top + nudge.y }
}

/**
 * Fit a picture of natural size (natW, natH) into the resolved box: `cover` scales to fill
 * and crops the source centred (Fabric cropX/cropY), `contain` scales to fit and centres.
 * The resolver already sized the box from the asset meta; the page uses the real natural
 * size so a wrong or missing meta never stretches a picture.
 */
export function fitPicture(
  img: FabricImage,
  natW: number,
  natH: number,
  box: { x: number; y: number; w: number; h: number },
  fit: 'cover' | 'contain',
): void {
  if (natW <= 0 || natH <= 0) return
  if (fit === 'cover') {
    const s = Math.max(box.w / natW, box.h / natH)
    const cw = box.w / s
    const ch = box.h / s
    img.set({
      cropX: (natW - cw) / 2,
      cropY: (natH - ch) / 2,
      width: cw,
      height: ch,
      scaleX: s,
      scaleY: s,
      left: box.x,
      top: box.y,
    })
  } else {
    const s = Math.min(box.w / natW, box.h / natH)
    img.set({
      cropX: 0,
      cropY: 0,
      width: natW,
      height: natH,
      scaleX: s,
      scaleY: s,
      left: box.x + (box.w - natW * s) / 2,
      top: box.y + (box.h - natH * s) / 2,
    })
  }
  img.setCoords()
}

export const PICTURE_DEFAULTS = {
  originX: 'left',
  originY: 'top',
  objectCaching: false,
  selectable: false,
  evented: false,
  visible: false,
} as const
