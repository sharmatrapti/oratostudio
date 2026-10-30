// Scene edits as pure functions (spec 07, sections 5.1 and 6.1; FR-11, FR-13). Each takes a
// scene and returns a new, validated scene; nothing is written here. Relative layout ops
// persist as words and percentages (`size`, `scale`, `nudge`, `alignTo`, `stack`), never as
// pixels, so a re-layout on an aspect change keeps the intent. `element_edit`,
// `element_remove` and `project_settings` (WP 1.6) are thin wrappers over these.
import { nearest } from '../nearest.js'
import { validateScene, type DrawnElementT, type ElementT, type Scene } from '../scene.js'
import {
  SIZE_STEPS,
  SIZE_WORDS,
  type AlignSide,
  type SizeWord,
  type SlotName,
} from '../vocabulary.js'

export class OpError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OpError'
  }
}

type Json = Record<string, unknown>

function clone(scene: Scene): Scene {
  return structuredClone(scene)
}

function allElementIds(scene: Scene): string[] {
  return scene.scenes.flatMap((s) => s.elements.map((e) => e.id))
}

/** The element with this id and where it lives; an unknown id names the nearest one. */
export function findElement(
  scene: Scene,
  id: string,
): { sceneIndex: number; index: number; el: ElementT } {
  for (const [sceneIndex, sec] of scene.scenes.entries()) {
    const index = sec.elements.findIndex((e) => e.id === id)
    if (index >= 0) return { sceneIndex, index, el: sec.elements[index]! }
  }
  const hint = nearest(id, allElementIds(scene), {})
  throw new OpError(`unknown element "${id}"${hint ? `; did you mean "${hint.value}"?` : ''}`)
}

function drawn(scene: Scene, id: string): DrawnElementT {
  const { el } = findElement(scene, id)
  if (el.type === 'audio' || el.type === 'captions') {
    throw new OpError(`element "${id}" is ${el.type} and has no placement`)
  }
  return el
}

/** Objects merge, arrays and values replace, `null` deletes the key. */
export function mergePatch<T>(target: T, patch: unknown): T {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch as T
  const out: Json =
    target && typeof target === 'object' && !Array.isArray(target) ? { ...(target as Json) } : {}
  for (const [k, v] of Object.entries(patch as Json)) {
    if (v === null) delete out[k]
    else out[k] = mergePatch(out[k], v)
  }
  return out as T
}

// ---- generic edits

export function patchElement(scene: Scene, id: string, patch: Json): Scene {
  if ('id' in patch && patch.id !== id) throw new OpError('an element id cannot be changed')
  const next = clone(scene)
  const { sceneIndex, index, el } = findElement(next, id)
  next.scenes[sceneIndex]!.elements[index] = mergePatch(el, patch)
  return validateScene(next)
}

export function addElement(
  scene: Scene,
  element: Json,
  where: { scene?: string; after?: string } = {},
): Scene {
  const next = clone(scene)
  const id = element.id
  if (typeof id !== 'string' || !id) throw new OpError('a new element needs an id')
  if (allElementIds(next).includes(id) || next.audio.some((a) => a.id === id)) {
    throw new OpError(`id "${id}" is already used`)
  }
  let sceneIndex = next.scenes.length - 1
  if (where.scene) {
    sceneIndex = next.scenes.findIndex((s) => s.id === where.scene)
    if (sceneIndex < 0) {
      const hint = nearest(
        where.scene,
        next.scenes.map((s) => s.id),
        {},
      )
      throw new OpError(
        `unknown scene "${where.scene}"${hint ? `; did you mean "${hint.value}"?` : ''}`,
      )
    }
  }
  const list = next.scenes[sceneIndex]!.elements as unknown[]
  if (where.after) {
    const at = next.scenes[sceneIndex]!.elements.findIndex((e) => e.id === where.after)
    if (at < 0) findElement(next, where.after)
    list.splice(at + 1, 0, element)
  } else {
    list.push(element)
  }
  return validateScene(next)
}

export function removeElement(scene: Scene, id: string): Scene {
  const next = clone(scene)
  const { sceneIndex, index } = findElement(next, id)
  next.scenes[sceneIndex]!.elements.splice(index, 1)
  // Drop it from any stack; an emptied stack goes too.
  for (const sec of next.scenes) {
    for (const e of sec.elements) {
      if (e.type === 'audio' || e.type === 'captions') continue
      const st = e.placement.stack
      if (!st) continue
      st.with = st.with.filter((c) => c !== id)
      if (st.with.length === 0) delete e.placement.stack
    }
  }
  return validateScene(next)
}

export function setSettings(scene: Scene, patch: Json): Scene {
  const next = clone(scene)
  let settings = mergePatch(next.settings, patch) as Json
  // A new aspect re-derives the frame size unless the patch gives one (FR-5).
  if ('aspect' in patch && !('width' in patch) && !('height' in patch)) {
    const { width: _w, height: _h, ...rest } = settings
    void _w
    void _h
    settings = rest
  }
  next.settings = settings as Scene['settings']
  return validateScene(next)
}

// ---- relative layout ops (FR-13)

/** Scales a picture, video or shape may take; the same steps as text sizes (SIZE_STEPS). */
const SCALE_STEPS = SIZE_WORDS.map((w) => SIZE_STEPS[w])

export type SizeChange = 'larger' | 'smaller' | SizeWord | number

/**
 * One size step, a size word, or a number. Text changes `size` (a word, or px at 1080 when a
 * number); everything else changes `placement.scale` through the same steps.
 */
export function resize(scene: Scene, id: string, change: SizeChange): Scene {
  const el = drawn(scene, id)
  if (el.type === 'text') {
    if (typeof change === 'number') return patchElement(scene, id, { size: change })
    if (change !== 'larger' && change !== 'smaller')
      return patchElement(scene, id, { size: change })
    const current = el.size ?? 'm'
    if (typeof current === 'number') {
      return patchElement(scene, id, { size: current * (change === 'larger' ? 1.25 : 0.8) })
    }
    const i = SIZE_WORDS.indexOf(current) + (change === 'larger' ? 1 : -1)
    const word = SIZE_WORDS[i]
    if (!word) {
      throw new OpError(
        `"${id}" is already the ${change === 'larger' ? 'largest' : 'smallest'} size (${current}); give a number for more`,
      )
    }
    return patchElement(scene, id, { size: word })
  }
  let scale: number
  if (typeof change === 'number') scale = change
  else if (change === 'larger' || change === 'smaller') {
    const current = el.placement.scale ?? 1
    const step =
      change === 'larger'
        ? SCALE_STEPS.find((s) => s > current + 1e-6)
        : [...SCALE_STEPS].reverse().find((s) => s < current - 1e-6)
    if (step === undefined) {
      throw new OpError(
        `"${id}" is already at the ${change === 'larger' ? 'largest' : 'smallest'} step (scale ${current}); give a number for more`,
      )
    }
    scale = step
  } else scale = SIZE_STEPS[change]
  return patchElement(scene, id, { placement: { scale: scale === 1 ? null : scale } })
}

function pct(v: number | string): number {
  if (typeof v === 'number') return v
  const m = /^(-?\d+(?:\.\d+)?)%$/.exec(v.trim())
  if (!m) throw new OpError(`"${v}" is not a percentage like "3%"`)
  return parseFloat(m[1]!)
}

const fmtPct = (n: number) => `${Math.round(n * 100) / 100}%`

/** Move by a share of the frame; adds to any nudge already there. Numbers are percent. */
export function nudge(scene: Scene, id: string, by: { x?: number | string; y?: number | string }) {
  const el = drawn(scene, id)
  const cur = el.placement.nudge ?? {}
  const x = (cur.x ? pct(cur.x) : 0) + (by.x !== undefined ? pct(by.x) : 0)
  const y = (cur.y ? pct(cur.y) : 0) + (by.y !== undefined ? pct(by.y) : 0)
  const n: Json = {}
  n.x = x === 0 ? null : fmtPct(x)
  n.y = y === 0 ? null : fmtPct(y)
  const next = patchElement(scene, id, { placement: { nudge: n } })
  const after = drawn(next, id).placement.nudge
  if (after && Object.keys(after).length === 0) {
    return patchElement(next, id, { placement: { nudge: null } })
  }
  return next
}

/** Put an element in a slot: pixel coordinates, nudge, alignTo and anchor are dropped. */
export function moveTo(scene: Scene, id: string, slot: SlotName): Scene {
  drawn(scene, id)
  return patchElement(scene, id, {
    placement: {
      slot,
      x: null,
      y: null,
      width: null,
      height: null,
      nudge: null,
      alignTo: null,
      anchor: null,
      align: null,
    },
  })
}

/** Line one side up with another element's or with the frame's safe area. */
export function alignTo(scene: Scene, id: string, to: string, side: AlignSide): Scene {
  drawn(scene, id)
  if (to !== 'frame') drawn(scene, to)
  if (to === id) throw new OpError(`"${id}" cannot align to itself`)
  return patchElement(scene, id, { placement: { alignTo: { to, side } } })
}

export const GAP_WORDS = { none: '0%', small: '2%', medium: '4%', large: '8%' } as const
export type GapWord = keyof typeof GAP_WORDS

/**
 * Lay `children` under `parent`, top to bottom, with a gap (FR-13). The children take the
 * parent's slot so they wrap to the same width; their own nudge and alignTo are dropped.
 */
export function stack(
  scene: Scene,
  parent: string,
  children: string[],
  gap: GapWord | `${number}%` = 'small',
): Scene {
  const p = drawn(scene, parent)
  for (const c of children) {
    drawn(scene, c)
    if (c === parent) throw new OpError(`"${parent}" cannot stack under itself`)
  }
  const gapPct = gap in GAP_WORDS ? GAP_WORDS[gap as GapWord] : gap
  let next = patchElement(scene, parent, {
    placement: { stack: { with: children, gap: gapPct } },
  })
  for (const c of children) {
    next = patchElement(next, c, {
      placement: {
        ...(p.placement.slot ? { slot: p.placement.slot } : {}),
        nudge: null,
        alignTo: null,
      },
    })
  }
  return next
}
