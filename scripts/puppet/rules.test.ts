// Joint limits, balance and gravity timing (spec 07, 9.1 "Motion rules", D17; WP 2.12): a joint
// turned past its limit is reported with its worst frame; her weight leaving what holds her up is
// reported, and not while a seat bears it or while she is in the air; `fall` gains speed all the
// way, `rise` loses it, `land` passes its key a little and comes back.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { ease, issuesForAction, parsePuppetKeys, readPuppetKeys } from './keys.ts'
import { makePuppetSource, PUPPET_KEYS } from './fixture-puppet.ts'
import { parsePuppet } from './puppet-svg.ts'
import { renderPuppet } from './render-puppet.ts'

// Feet at x = 80 and 120 on the floor at y = 200; the body's weight in the torso above them.
const doc = parsePuppet(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="220">
  <g id="part:root" data-pivot="100 200">
    <g id="part:foot-a" data-pivot="80 200"><rect x="70" y="200" width="20" height="8" fill="#ffffff"/></g>
    <g id="part:foot-b" data-pivot="120 200"><rect x="110" y="200" width="20" height="8" fill="#ffffff"/></g>
    <g id="part:torso" data-pivot="100 150">
      <rect x="85" y="80" width="30" height="70" fill="#55aa77"/>
      <g id="part:head" data-pivot="100 80"><circle cx="100" cy="62" r="18" fill="#ffcc99"/></g>
    </g>
  </g>
</svg>`)
const action = { name: 'lean', frames: [1, 21] as [number, number] }
const RIG = `limits:
  head: {rotate: [-25, 25]}
balance:
  masses:
    - {part: torso, weight: 60, at: [100, 110]}
    - {part: head, weight: 8, at: [100, 62]}
  feet: [foot-a, foot-b]
  halfWidth: 10
  margin: 5
`
const issues = (body: string) =>
  issuesForAction(doc, parsePuppetKeys(parseYaml(RIG + body)), action)

describe('joint limits', () => {
  it('reports a joint turned past its limit, with the worst frame', () => {
    const found = issues(`actions:
  lean:
    keys:
      - {at: 11, part: head, rotate: 40, ease: linear}
`)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ rule: 'limit', part: 'head', frame: 11 })
    expect(found[0]!.message).toContain('15.0 past its limit of -25..25')
  })
  it('says nothing inside the limit', () => {
    expect(
      issues(`actions:
  lean:
    keys:
      - {at: 11, part: head, rotate: 25}
`),
    ).toEqual([])
  })
})

describe('balance', () => {
  // feet span 70..130; with the margin, 65..135
  it('reports her weight leaving her feet', () => {
    const found = issues(`actions:
  lean:
    keys:
      - {at: 11, part: torso, x: 60, ease: linear}
`)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ rule: 'balance', frame: 11 })
    expect(found[0]!.message).toContain('25 px outside')
  })
  it('lets a seat bear it', () => {
    expect(
      issues(`actions:
  lean:
    seat: {from: 5, to: 17, x: [60, 200]}
    keys:
      - {at: 5, part: torso, x: 0}
      - {at: 11, part: torso, x: 60}
      - {at: 17, part: torso, x: 0}
`),
    ).toEqual([])
  })
  it('does not judge her while she is in the air', () => {
    expect(
      issues(`actions:
  lean:
    keys:
      - {at: 11, part: foot-a, y: -30}
      - {at: 11, part: foot-b, y: -30}
      - {at: 11, part: torso, x: 60}
      - {at: 6, part: torso, x: 0}
      - {at: 16, part: torso, x: 0}
      - {at: 6, part: foot-a, y: -30}
      - {at: 6, part: foot-b, y: -30}
      - {at: 16, part: foot-a, y: -30}
      - {at: 16, part: foot-b, y: -30}
`),
    ).toEqual([])
  })
  it('counts a single foot on the floor as a narrower support', () => {
    // foot-b lifts: only 70..90 holds her, and her weight is at 100
    const found = issues(`actions:
  lean:
    keys:
      - {at: 11, part: foot-b, y: -30}
`)
    expect(found).toHaveLength(1)
    expect(found[0]!.rule).toBe('balance')
  })
})

describe('gravity eases', () => {
  it('fall gains speed all the way and rise loses it', () => {
    expect(ease('fall', 0.5)).toBe(0.25)
    expect(ease('rise', 0.5)).toBe(0.75)
    expect(ease('fall', 1)).toBe(1)
    expect(ease('rise', 1)).toBe(1)
  })
  it('land passes its key a little and comes back to it', () => {
    const peak = Math.max(...[0.5, 0.6, 0.7, 0.8].map((t) => ease('land', t)))
    expect(peak).toBeGreaterThan(1.04)
    expect(peak).toBeLessThan(1.1)
    expect(ease('land', 0)).toBeCloseTo(0)
    expect(ease('land', 1)).toBeCloseTo(1)
  })
})

describe('a render stops on a broken rule', () => {
  it('refuses to write frames, lists the rule, and renders with force', () => {
    const dir = makePuppetSource(mkdtempSync(join(tmpdir(), 'oratostudio-rules-')))
    try {
      // the waving hand is declared held: it is not
      writeFileSync(
        join(dir, 'actions.puppet.yaml'),
        PUPPET_KEYS.replace(
          '  wave:\n',
          '  wave:\n    contacts:\n      - {part: hand, from: 101, to: 130}\n',
        ),
      )
      expect(() => renderPuppet(dir, { only: ['wave'] })).toThrow(
        /motion rules broken[\s\S]*hand is held/,
      )
      expect(renderPuppet(dir, { only: ['wave'], check: true }).issues).toHaveLength(1)
      expect(renderPuppet(dir, { only: ['wave'], force: true }).frames).toBe(30)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('weights from the body model (WP 2.17)', () => {
  const rig = (masses: string) =>
    parsePuppetKeys(
      parseYaml(`balance:\n  masses:\n${masses}  feet: [foot-a, foot-b]\nactions: {}\n`),
    ).balance!

  it("reads a point's weight from the model's segment, split by share", () => {
    const b = rig(
      '    - {part: head, segment: head, at: [100, 62]}\n    - {part: torso, segment: trunk, share: 0.76, at: [100, 110]}\n',
    )
    expect(b.masses[0]!.weight).toBeCloseTo(6.68, 6)
    expect(b.masses[1]!.weight).toBeCloseTo(42.57 * 0.76, 6)
  })

  it("reads a man's weights when the figure is a man", () => {
    const b = parsePuppetKeys(
      parseYaml(
        'balance:\n  sex: male\n  masses:\n    - {part: head, segment: head, at: [100, 62]}\n  feet: [foot-a]\nactions: {}\n',
      ),
    ).balance!
    expect(b.masses[0]!.weight).toBeCloseTo(6.94, 6)
  })

  it('refuses a point with both a segment and a weight, or neither', () => {
    expect(() => rig('    - {part: head, segment: head, weight: 8, at: [100, 62]}\n')).toThrow(
      /either segment/,
    )
    expect(() => rig('    - {part: head, at: [100, 62]}\n')).toThrow(/either segment/)
  })

  it("Nikki's weight map names a model segment for every point and makes a whole body", () => {
    const b = readPuppetKeys(
      join(import.meta.dirname, '../../art/nikki/actions.puppet.yaml'),
    ).balance!
    expect(b.masses).toHaveLength(15)
    expect(b.masses.reduce((n, m) => n + m.weight, 0)).toBeCloseTo(100, 1)
  })
})
