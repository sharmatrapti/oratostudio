// Follow-through (spec 07, 9.1 "Motion rules", D17; WP 2.12): a joint overshoots its key a
// little and settles; a heavy part is slower than a light one; both ends of an action stay on
// the keys; a loop's last frame flows into its first; a held part keeps to its keys; an action
// that does not turn follow-through on is untouched.
import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { follow, springFor } from './follow.ts'
import { parsePuppetKeys, posesForAction } from './keys.ts'
import { parsePuppet } from './puppet-svg.ts'

const step = (n: number, at: number, to: number) =>
  Array.from({ length: n }, (_, i) => (i < at ? 0 : to))

describe('follow', () => {
  it('passes its key by a little, then settles on it', () => {
    const out = follow(step(40, 5, 10), springFor(0.6), { settle: 1 })
    const peak = Math.max(...out)
    expect(peak).toBeGreaterThan(10.3)
    expect(peak).toBeLessThan(11.2)
    expect(out[30]!).toBeCloseTo(10, 1)
  })
  it('moves a heavy part later than a light one', () => {
    const light = follow(step(40, 5, 10), springFor(0.6), { settle: 1 })
    const heavy = follow(step(40, 5, 10), springFor(50), { settle: 1 })
    expect(heavy[7]!).toBeLessThan(light[7]! - 1)
  })
  it('keeps the first and last frames on the keys', () => {
    const target = [0, 0, 6, 12, 12, 12, 8, 2, 0]
    const out = follow(target, springFor(3))
    expect(out[0]).toBe(0)
    expect(out[target.length - 1]).toBe(0)
  })
  it('makes the loop repeat: its last frame flows into its first', () => {
    // 10 frames in, a 20-frame swing that loops, 10 frames out
    const loop = Array.from({ length: 20 }, (_, i) => 10 * Math.sin((2 * Math.PI * i) / 20))
    const target = [...step(10, 99, 0), ...loop, ...step(10, 99, 0)]
    const out = follow(target, springFor(8), { loop: [10, 29] })
    // the step across the wrap is like the steps beside it
    const wrap = Math.abs(out[10]! - out[29]!)
    const before = Math.abs(out[29]! - out[28]!)
    const after = Math.abs(out[11]! - out[10]!)
    expect(wrap).toBeLessThan(1.5 * Math.max(before, after))
    // and the loop is the settled one: running it again from its end gives the same frames
    const again = follow([...target.slice(0, 30), ...loop, ...target.slice(30)], springFor(8), {
      loop: [10, 29],
    })
    expect(again[15]!).toBeCloseTo(out[15]!, 6)
  })
  it('holds to the keys where it is not free, and scales with strength', () => {
    const target = step(30, 5, 10)
    const free = target.map((_, i) => (i < 12 ? 0 : 1))
    const held = follow(target, springFor(0.6), { free, settle: 1 })
    expect(held.slice(0, 12)).toEqual(target.slice(0, 12))
    expect(follow(target, springFor(0.6), { strength: 0 })).toEqual(target)
  })
})

describe('follow-through in an action', () => {
  const doc = parsePuppet(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">
  <g id="part:body" data-pivot="50 90">
    <g id="part:arm" data-pivot="50 40"><rect x="46" y="40" width="8" height="30" fill="#000000"/>
      <g id="part:hand" data-pivot="50 70"><circle cx="50" cy="74" r="5" fill="#000000"/></g>
    </g>
  </g>
</svg>`)
  const action = {
    name: 'lift',
    frames: [1, 40] as [number, number],
    loop: [15, 30] as [number, number],
  }
  const yaml = (on: boolean, extra = '') => `follow:
  weights: {arm: 3, hand: 0.6}
actions:
  lift:
    follow: ${on}
${extra}    keys:
      - {at: 8, part: arm, rotate: -90, ease: linear}
      - {at: 30, part: arm, rotate: -90}
      - {at: 8, part: hand, rotate: 20, ease: linear}
      - {at: 30, part: hand, rotate: 20}
`
  const arm = (text: string, f: number) =>
    posesForAction(doc, parsePuppetKeys(parseYaml(text)), action)
      .get(f)!
      .parts.get('arm')!.rotate

  it('leaves an action alone unless it turns follow-through on', () => {
    expect(arm(yaml(false), 8)).toBe(-90)
    expect(arm(yaml(false), 11)).toBe(-90)
  })
  it('lags, overshoots and settles when it is on, with the ends at home', () => {
    expect(arm(yaml(true), 8)).toBeGreaterThan(-90) // not there yet
    expect(Math.min(...[9, 10, 11, 12, 13].map((f) => arm(yaml(true), f)))).toBeLessThan(-91)
    expect(arm(yaml(true), 28)).toBeCloseTo(-90, 1)
    expect(arm(yaml(true), 1)).toBe(0)
    expect(arm(yaml(true), 40)).toBe(0)
  })
  it('follows through by default: an action has to turn it off', () => {
    const text = yaml(true).replace('    follow: true\n', '')
    expect(arm(text, 8)).toBeGreaterThan(-90)
  })
  it('keeps a held part on its keys', () => {
    expect(arm(yaml(true, '    hold: [arm]\n'), 11)).toBe(-90)
  })
})
