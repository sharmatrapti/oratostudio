// WP 2.14: a character walks into the frame and out of it. The distance sets the steps, and the
// ground moves with the feet.
import { describe, expect, it } from 'vitest'
import {
  resolveScene,
  spriteFrameAt,
  validateScene,
  type ResolvedElement,
  type SpriteTimeline,
} from '../src/index.js'

const travel = { intro: 345, loop: 1060, exit: 345, stop: 20 / 30 }
const body = { x: 700, y: 150, width: 760, height: 1920 }
const actions = {
  idle: { start: 0, end: 2, default: true, bounds: body },
  wave: { start: 2, end: 4, loop: { start: 2.4, end: 3.6 }, bounds: body },
  'walk-across': {
    start: 4,
    end: 4 + 74 / 30,
    loop: { start: 4 + 20 / 30, end: 4 + 50 / 30 },
    bounds: { ...body, x: 540, width: 1080 },
    travel,
  },
}
const scene = (list: unknown[], slot = 'character-left', extra: object = {}) => ({
  version: 1,
  assets: [
    {
      id: 'nikki',
      kind: 'character2d',
      src: 'assets://characters/nikki/high.webm',
      meta: { width: 2160, height: 2160, fps: 30, facing: 'right', groundY: 2074, actions },
    },
  ],
  scenes: [
    {
      id: 's1',
      duration: 12,
      elements: [
        {
          id: 'n',
          type: 'character2d',
          asset: 'nikki',
          actions: list,
          timeline: { start: 0, duration: 'until end' },
          placement: { slot },
          ...extra,
        },
      ],
    },
  ],
})
const resolve = (list: unknown[], slot?: string): ResolvedElement & { sprite: SpriteTimeline } => {
  return resolveScene(validateScene(scene(list, slot))).scenes[0]!.elements[0] as never
}
const shift = (e: { sprite: SpriteTimeline; box: { w: number } }, t: number) =>
  ((spriteFrameAt(e.sprite, t)?.walk?.shift ?? 0) * e.box.w) / 2160
/** The body's left and right edge in the frame at t, at its widest. */
const edges = (e: ResolvedElement & { sprite: SpriteTimeline }, t: number) => {
  const mid = e.box.x + e.box.w / 2 + shift(e, t)
  const half = (540 / 2160) * e.box.w
  return [mid - half, mid + half] as const
}

describe('walking across the frame', () => {
  it.each([
    ['left', 'character-left'],
    ['left', 'character-right'],
    ['right', 'character-left'],
    ['right', 'character-right'],
  ] as const)('walks in from the %s to %s and stands in her place', (from, slot) => {
    const e = resolve(
      [{ name: 'walk-across', from }, 'wave'].map((a) => (typeof a === 'string' ? { name: a } : a)),
      slot,
    )
    const [l, r] = edges(e, 0)
    if (from === 'left') expect(r).toBeLessThanOrEqual(0)
    else expect(l).toBeGreaterThanOrEqual(1920)
    const walk = e.sprite.actions[0]!
    expect(shift(e, walk.to - 0.01)).toBeCloseTo(0, 1)
    expect(shift(e, walk.to + 0.5)).toBe(0)
    expect(spriteFrameAt(e.sprite, 0)!.walk!.dir).toBe(from === 'left' ? 1 : -1)
    // outside the frame she is already walking: no turn away first
    expect(e.sprite.segments[0]!.kind).toBe('loop')
    // and she comes into view at once: within three frames of the first
    if (from === 'left') expect(edges(e, 0.1)[1]).toBeGreaterThan(0)
    else expect(edges(e, 0.1)[0]).toBeLessThan(1920)
  })
  it('walks out and stays out', () => {
    const e = resolve([{ name: 'wave' }, { name: 'walk-across', to: 'right' }])
    const w = e.sprite.actions[1]!
    expect(shift(e, w.from)).toBe(0)
    expect(e.sprite.segments.at(-1)!.kind).toBe('loop')
    expect(edges(e, w.to)[0]).toBeGreaterThanOrEqual(1920)
    expect(edges(e, 11.9)[0]).toBeGreaterThanOrEqual(1920)
  })
  it('moves at an even speed while walking and never backwards', () => {
    const e = resolve([{ name: 'walk-across', from: 'left' }])
    const at = Array.from({ length: 200 }, (_, i) => shift(e, i / 30))
    const steps = at.slice(1).map((x, i) => x - at[i]!)
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(-1e-6)
    expect(Math.max(...steps)).toBeLessThan((1060 / 30) * (e.box.w / 2160) + 0.01)
  })
  it('rests in the default action after walking in alone', () => {
    const e = resolve([{ name: 'walk-across', from: 'left' }])
    expect(e.sprite.actions.map((a) => a.name)).toEqual(['walk-across', 'idle'])
  })
  it.each([
    [[{ name: 'walk-across' }], /needs one of from or to/],
    [[{ name: 'wave' }, { name: 'walk-across', from: 'left' }], /must be the first/],
    [[{ name: 'walk-across', to: 'left' }, { name: 'wave' }], /must be the last/],
    [[{ name: 'wave', from: 'left' }], /stays in place.*walk-across/],
    [[{ name: 'walk-across', to: 'left', duration: 3 }], /leave duration out/],
  ])('says what is wrong with %j', (list, message) => {
    expect(() => validateScene(scene(list))).toThrow(message)
  })
})
