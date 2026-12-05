// Limbs and contacts (spec 07, 9.1 "Motion rules", D17; WP 2.12): a placed foot is where its
// target says, whatever the hips do; the upper part is redrawn from the hip to the knee; a foot
// out of reach and a held part that slides are reported; an action without targets is untouched.
import { describe, expect, it } from 'vitest'
import { issuesForAction, parsePuppetKeys, posesForAction } from './keys.ts'
import { solveLimb, span, type LimbGeometry } from './limbs.ts'
import { parsePuppet, poseSvg, worldPivot } from './puppet-svg.ts'
import { parse as parseYaml } from 'yaml'

// A figure with one leg: the hip at (100, 100), the knee at (100, 160), the foot at (100, 220).
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="240">
  <g id="part:root" data-pivot="100 230">
    <g id="part:leg" data-pivot="100 100">
      <g id="part:thigh" data-pivot="100 100">
        <g id="shape:thigh:stand"><rect x="88" y="100" width="24" height="60" fill="#334455"/></g>
      </g>
      <g id="part:shin" data-pivot="100 160">
        <rect x="90" y="160" width="20" height="60" fill="#334455"/>
        <g id="part:foot" data-pivot="100 220">
          <rect x="86" y="220" width="28" height="10" fill="#ffffff"/>
        </g>
        <g id="part:knee" data-pivot="100 160">
          <g id="shape:knee:off"></g>
        </g>
      </g>
    </g>
    <g id="part:torso" data-pivot="100 100" data-tint="1">
      <rect x="80" y="40" width="40" height="60" fill="#55aa77"/>
    </g>
  </g>
</svg>
`
const LIMBS = `limbs:
  leg: {upper: thigh, lower: shin, end: foot, cap: knee, hipRadius: 12, kneeRadius: 10, fill: "#334455", shade: 0.07}
`
const doc = parsePuppet(SVG)
const action = { name: 'step', frames: [1, 21] as [number, number] }
const keysOf = (body: string) => parsePuppetKeys(parseYaml(LIMBS + body))
const foot = (keys: ReturnType<typeof keysOf>, f: number) =>
  worldPivot(doc, posesForAction(doc, keys, action).get(f)!, 'foot')

describe('solveLimb', () => {
  const g: LimbGeometry = {
    hip: { x: 100, y: 100 },
    knee: { x: 100, y: 160 },
    end: { x: 100, y: 220 },
    hipRadius: 12,
    kneeRadius: 10,
    fill: '#334455',
    shade: 0,
  }
  it('rests in the home pose and redraws nothing', () => {
    const s = solveLimb(g, { x: 0, y: 0 }, { side: 0, lift: 0, turn: 0 })
    expect(s.rest).toBe(true)
    expect(s.lower).toEqual({ rotate: 0, x: 0, y: 0 })
    expect(s.beyond).toBe(0)
  })
  it('carries the lower part up with a lifted foot and shortens the upper part', () => {
    const s = solveLimb(g, { x: 0, y: 0 }, { side: 0, lift: 30, turn: 0 })
    expect(s.rest).toBe(false)
    expect(s.lower).toEqual({ rotate: 0, x: 0, y: -30 })
    expect(s.span).toBeCloseTo(30)
    expect(s.beyond).toBe(0)
  })
  it('keeps the foot on the floor when the hips drop', () => {
    const s = solveLimb(g, { x: 0, y: 40 }, { side: 0, lift: 0, turn: 0 })
    // the group moved down 40; the lower part moves back up 40 inside it
    expect(s.lower).toEqual({ rotate: 0, x: 0, y: -40 })
    expect(s.span).toBeCloseTo(20)
  })
  it('turns the lower part about the foot and levels the foot again', () => {
    const s = solveLimb(g, { x: 0, y: 0 }, { side: 0, lift: 0, turn: 10 })
    expect(s.endRotate).toBe(-10)
    // the knee swings to screen right of the foot by 60 sin 10
    expect(s.lower.x).toBeCloseTo(60 * Math.sin((10 * Math.PI) / 180))
  })
  it('measures how far a foot is beyond reach', () => {
    const s = solveLimb(g, { x: 0, y: 0 }, { side: 0, lift: -25, turn: 0 })
    expect(s.beyond).toBeCloseTo(25)
  })
  it('draws only the larger end when one sits inside the other', () => {
    expect(span({ x: 0, y: 0 }, 12, { x: 1, y: 0 }, 10).under).toBe('')
  })
})

describe('targets in an action', () => {
  it('puts the foot where the target says, and home at both ends', () => {
    const keys = keysOf(`actions:
  step:
    targets:
      - {at: 11, limb: leg, side: 12, lift: 30}
`)
    expect(foot(keys, 1)).toEqual({ x: 100, y: 220 })
    expect(foot(keys, 21)).toEqual({ x: 100, y: 220 })
    const mid = foot(keys, 11)
    expect(mid.x).toBeCloseTo(112)
    expect(mid.y).toBeCloseTo(190)
    expect(issuesForAction(doc, keys, action)).toEqual([])
  })
  it('holds a planted foot while the hips move', () => {
    const keys = keysOf(`actions:
  step:
    keys:
      - {at: 11, part: leg, y: 35}
      - {at: 11, part: torso, y: 35}
    targets:
      - {at: 11, limb: leg, lift: 0}
    contacts:
      - {part: foot, from: 1, to: 21}
`)
    for (let f = 1; f <= 21; f++) {
      const w = foot(keys, f)
      expect(w.x).toBeCloseTo(100)
      expect(w.y).toBeCloseTo(220)
    }
    expect(issuesForAction(doc, keys, action)).toEqual([])
  })
  it('redraws the upper part and the knee, on the mask in black', () => {
    const keys = keysOf(`actions:
  step:
    targets:
      - {at: 11, limb: leg, lift: 30}
`)
    const poses = posesForAction(doc, keys, action)
    expect(poses.get(1)!.drawn).toBeUndefined()
    const pose = poses.get(11)!
    expect([...pose.drawn!.keys()].sort()).toEqual(['knee', 'thigh'])
    const beauty = poseSvg(doc, pose)
    expect(beauty).toMatch(/<g id="shape:thigh:stand" display="none">/)
    expect(beauty).toContain('fill="#334455"/><path')
    expect(poseSvg(doc, pose, { hide: ['shade'] })).not.toContain('fill-opacity')
    const mask = poseSvg(doc, pose, { layer: 'mask' })
    expect(mask).not.toContain('#334455')
  })
  it('reports a foot out of reach', () => {
    const keys = keysOf(`actions:
  step:
    targets:
      - {at: 11, limb: leg, side: 80}
`)
    const issues = issuesForAction(doc, keys, action)
    expect(issues).toHaveLength(1)
    expect(issues[0]!.rule).toBe('reach')
    expect(issues[0]!.frame).toBe(11)
  })
  it('refuses keys on a part the limb places, and a target off the home pose at an end', () => {
    expect(() =>
      posesForAction(
        doc,
        keysOf(`actions:
  step:
    keys:
      - {at: 11, part: shin, rotate: 5}
    targets:
      - {at: 11, limb: leg, lift: 10}
`),
        action,
      ),
    ).toThrow(/shin has keys of its own/)
    expect(() =>
      posesForAction(
        doc,
        keysOf(`actions:
  step:
    targets:
      - {at: 21, limb: leg, lift: 10}
`),
        action,
      ),
    ).toThrow(/last frame must be the home pose/)
  })
})

describe('contacts', () => {
  it('reports a held part that slides, with the worst frame', () => {
    const keys = keysOf(`actions:
  step:
    keys:
      - {at: 11, part: shin, x: 9, ease: linear}
    contacts:
      - {part: foot, from: 1, to: 11}
`)
    const issues = issuesForAction(doc, keys, action)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ rule: 'contact', part: 'foot', frame: 11 })
    expect(issues[0]!.message).toContain('slides 9.0 px')
  })
  it('lets a part drift inside its tolerance', () => {
    const keys = keysOf(`actions:
  step:
    keys:
      - {at: 11, part: shin, x: 0.8}
    contacts:
      - {part: foot, from: 1, to: 21}
`)
    expect(issuesForAction(doc, keys, action)).toEqual([])
  })
})
