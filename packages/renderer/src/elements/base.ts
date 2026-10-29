import type { FabricObject } from 'fabric'
import type { ResolvedElement } from '@oratostudio/scene-schema'

/** One drawn element of the scene graph: a Fabric object plus its global time window. */
export interface SceneElement {
  id: string
  sceneId: string
  /** Global seconds. */
  start: number
  end: number
  object: FabricObject
  /** Per-frame update for elements with their own clock (video, characters). WP 1.1. */
  updateAtTime?(t: number): Promise<void>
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
