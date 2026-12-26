// The shared side-view actions (WP 2.16): they fit a body with other proportions, and they still draw
// Nikki's approved frames exactly.
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readSideBody } from '../body/human.ts'
import { drawnIssues, loadDrawn, type DrawnAction } from '../drawn.ts'

const root = join(import.meta.dirname, '../../..')
const nikki = join(root, 'art/nikki/side')
const test = join(root, 'fixtures/characters/test-body/side')
type Walk = DrawnAction &
  Record<'INTRO' | 'LOOP' | 'EXIT' | 'STOP' | 'D1' | 'D2' | 'STRIDE', number>
type Karate = DrawnAction & Record<'L' | 'EX' | 'N', number>
const load = <T>(dir: string, name: string) => loadDrawn(join(dir, name)) as unknown as T
const fps = 30

/** One fingerprint over every frame an action draws. */
const fingerprint = (a: DrawnAction, count: number) => {
  const h = createHash('sha1')
  for (let i = 0; i < count; i++) h.update(String(a.frame(i)))
  return h.digest('hex')
}

describe("Nikki's approved side-view actions", () => {
  // Change these only when the owner has approved new frames and the pack has been rebuilt.
  it('draws the walk exactly as approved on 2026-12-25', () => {
    expect(fingerprint(load<Walk>(nikki, 'walk.mjs'), 74)).toBe(
      '4c304c853e39bd71f5554d505780376874b2f7ef',
    )
  })
  it('draws karate exactly as approved on 2026-12-26', () => {
    expect(fingerprint(load<Karate>(nikki, 'karate.mjs'), 216)).toBe(
      'd100f51f6754f14245b0c18038d509091a9b27f2',
    )
  })
})

describe('a body with other proportions', () => {
  const body = readSideBody(join(test, 'body.json'))
  const hers = readSideBody(join(nikki, 'body.json'))
  const walk = load<Walk>(test, 'walk.mjs')
  const karate = load<Karate>(test, 'karate.mjs')
  const walkRange = {
    name: 'walk',
    frames: [0, walk.INTRO + walk.LOOP + walk.EXIT - 1] as [number, number],
    loop: [walk.INTRO, walk.INTRO + walk.LOOP - 1] as [number, number],
  }
  const walkTravel = { intro: walk.D1, loop: walk.STRIDE, exit: walk.D2, stop: walk.STOP / fps }
  const karateRange = {
    name: 'karate',
    frames: [0, karate.N - 1] as [number, number],
    loop: [karate.L, karate.EX - 1] as [number, number],
  }

  it('has shorter legs, a longer trunk and a bigger head than Nikki', () => {
    expect(body.thigh + body.shin).toBeLessThan((hers.thigh + hers.shin) * 0.85)
    expect(body.hip[1] - body.shoulder[1]).toBeGreaterThan((hers.hip[1] - hers.shoulder[1]) * 1.15)
    expect(body.jaw[1] - body.crown[1]).toBeGreaterThan((hers.jaw[1] - hers.crown[1]) * 1.2)
  })

  it('walks across with every motion rule, lesson check and body-model check kept', () => {
    expect(drawnIssues(walk, walkRange, walkTravel, fps, body)).toEqual([])
    expect(walk.STRIDE).toBeLessThan(1060) // shorter legs, a shorter stride
  })

  it('does karate with every check kept, and no hand work', () => {
    expect(drawnIssues(karate, karateRange, undefined, fps, body)).toEqual([])
  })

  it('makes the same angles as Nikki, at its own size', () => {
    const hersK = load<Karate>(nikki, 'karate.mjs')
    for (const i of [karate.L + 6, karate.L + 20, karate.L + 47]) {
      for (const k of [0, 1]) {
        const a = karate.body!(i).arms[k]!
        const b = hersK.body!(i).arms[k]!
        expect(a.swing).toBeCloseTo(b.swing, 6)
        expect(a.elbow).toBeCloseTo(b.elbow, 6)
      }
    }
    // the kicking leg is out straight on both; the hips have dropped by the same share of the leg
    const at = karate.L + 47
    expect(Math.abs(karate.track(at).near!.knee - hersK.track(at).near!.knee)).toBeLessThan(1)
    const drop = (k: Karate, b: typeof body) =>
      (k.body!(k.L).hip[1] - b.hip[1]) / (b.thigh + b.shin)
    expect(drop(karate, body)).toBeCloseTo(drop(hersK, hers), 6)
  })

  it('lands a stepping foot on its ball when the ankle cannot take a flat landing', () => {
    const land = karate.EX + 12
    expect(karate.track(land).near!.pitch).toBeGreaterThan(1)
    expect(karate.track(land + 6).near!.pitch).toBe(0)
    expect(load<Karate>(nikki, 'karate.mjs').track(land).near!.pitch).toBe(0)
  })

  // Known and left for when a male character is made: the actions were tuned inside a woman's ranges, and a
  // man's elbow and ankle give less. The model says so instead of letting it pass.
  it("is told when the same moves pass a man's narrower ranges", () => {
    const found = drawnIssues(karate, karateRange, undefined, fps, { ...body, sex: 'male' })
    expect(found.join('\n')).toMatch(
      /elbow bends the wrong way 3\.9 degrees .*; a person's goes 0\.8/,
    )
  })
})
