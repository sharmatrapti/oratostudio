import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { drawnIssues, loadDrawn, modelIssues, type DrawnAction } from '../drawn.ts'
import { loadPuppet } from '../render-puppet.ts'
import {
  JOINTS,
  SEGMENTS,
  carried,
  human,
  rangesOf,
  readHumanFile,
  readSideBody,
  solve,
  type SidePose,
} from './human.ts'

const src = join(import.meta.dirname, '../../../art/nikki')
const body = readSideBody(join(src, 'side/body.json'))
const { file, actions } = loadPuppet(src)
const drawn = (name: string) => ({
  module: loadDrawn(join(src, file.actions[name]!.drawn!)),
  range: actions.find((a) => a.name === name)!,
  travel: file.actions[name]!.travel,
})

/** Nikki standing still, side-on: feet under her hips, arms hanging. */
const standing = (): SidePose => ({
  at: [0, 0],
  lean: 0,
  neck: 0,
  legs: [0, 0].map(() => ({
    hip: [1080, 1190] as [number, number],
    ankle: [1080, 1990] as [number, number],
    pitch: 0,
    down: true,
  })),
  arms: [0, 0].map(() => ({ shift: 0, swing: 0, elbow: 0, wrist: 0 })),
})
/** A drawing that holds one pose for a second. */
const held = (pose: SidePose, meant: string[] = []): DrawnAction => ({
  frame: () => null,
  travel: () => 0,
  track: () => ({}),
  body: () => ({
    lean: 0,
    head: 0,
    hip: [1080, 1190],
    shoulders: 0,
    arms: [],
    hair: [],
    meant,
    pose,
  }),
})
const second = { name: 'held', frames: [0, 29] as [number, number] }
const found = (pose: SidePose, meant?: string[]) => modelIssues(held(pose, meant), second, body, 30)

describe('the human body model', () => {
  it('names a source for every joint and part, and the parts make a whole body', () => {
    const f = readHumanFile()
    for (const j of JOINTS) {
      for (const s of [f.joints[j]!.source].flat()) expect(f.sources[s], `${j}: ${s}`).toBeTruthy()
    }
    for (const s of SEGMENTS) expect(f.sources[f.segments[s]!.source], s).toBeTruthy()
    for (const sex of ['female', 'male'] as const) {
      const m = human(sex).segments
      const twice = ['upper-arm', 'forearm', 'hand', 'thigh', 'shin', 'foot'] as const
      const total = m.head.mass + m.trunk.mass + 2 * twice.reduce((t, s) => t + m[s].mass, 0)
      expect(total).toBeCloseTo(100, 1)
    }
  })

  it('lets a body file narrow a range and never widen one', () => {
    expect(rangesOf({ ...body, limits: { knee: { flex: 120 } } }).knee).toEqual({
      flex: 120,
      extend: 1.6,
    })
    expect(() => rangesOf({ ...body, limits: { elbow: { extend: 30 } } })).toThrow(
      /more than a human's 4.7/,
    )
  })

  it('reads a standing body: straight joints, weight over the feet, a little over half way up', () => {
    const s = solve(body, standing())
    for (const [name, v] of Object.entries(s.angles)) expect(Math.abs(v), name).toBeLessThan(4)
    expect(s.centre[0]).toBeGreaterThan(s.support![0])
    expect(s.centre[0]).toBeLessThan(s.support![1])
    const up = (body.ground - s.centre[1]) / (body.ground - body.crown[1])
    expect(up).toBeGreaterThan(0.5)
    expect(up).toBeLessThan(0.62)
    expect(found(standing())).toEqual([])
  })

  it('carries moving weight on: a second of speed lands about a third of that ahead', () => {
    const c = solve(body, standing()).centre
    expect(carried(body, c, 0)).toBe(c[0])
    const ahead = carried(body, c, 1000) - c[0]
    expect(ahead).toBeGreaterThan(250)
    expect(ahead).toBeLessThan(350)
  })
})

describe("the body model's checks on a side view", () => {
  it('finds an elbow bent backwards and a knee folded past what a knee can', () => {
    const p = standing()
    p.arms[0]!.elbow = 30
    expect(found(p)).toEqual([
      "the near elbow bends the wrong way 30.0 degrees at frame 0; a person's goes 4.7",
    ])
    const q = standing()
    q.legs[1] = { ...q.legs[1]!, ankle: [1080, 1380], down: false }
    expect(found(q).join()).toMatch(
      /the far knee bends 15\d\.\d degrees at frame 0; a person's goes 141.9/,
    )
  })

  it('finds a foot held level under a shin that is tipped far forward', () => {
    const p = standing()
    p.legs[0] = { ...p.legs[0]!, ankle: [700, 1990] }
    expect(found(p).join()).toMatch(/the near ankle pulls up \d+\.\d degrees/)
    expect(found(p, ['ankle-near', 'hip-near']).join()).not.toMatch(/ankle|hip/)
  })

  it('finds weight that is not over her feet, unless the frame means it', () => {
    // her whole upper body is carried a long way forward of her feet
    const p = standing()
    p.at = [260, 60]
    p.legs = p.legs.map((l) => ({ ...l, hip: [1340, 1250] as [number, number] }))
    const balance = (meant?: string[]) => found(p, meant).filter((m) => /balance/.test(m))
    expect(balance().join()).toMatch(
      /she is off balance at frame 0: her weight comes down \d+ px ahead of her feet \(30 frames from 0\)/,
    )
    expect(balance(['balance'])).toEqual([])
  })

  it('counts a foot in the air as ground where it is about to land', () => {
    // she tips forward for ten frames with one foot up, and that foot comes down under her weight
    const step = (i: number): SidePose => {
      const p = { ...standing(), at: [Math.min(i, 10) * 30, 0] as [number, number] }
      const x = 1080 + Math.min(i, 10) * 30
      p.legs = [
        { hip: [x, 1190], ankle: [1080, 1990], pitch: 0, down: true },
        { hip: [x, 1190], ankle: [1080 + 500, i < 10 ? 1900 : 1990], pitch: 0, down: i >= 10 },
      ]
      return p
    }
    const d: DrawnAction = { ...held(standing()), body: (i) => ({ ...held(step(i)).body!(i) }) }
    expect(modelIssues(d, second, body, 30).filter((m) => /balance/.test(m))).toEqual([])
    const never: DrawnAction = {
      ...d,
      body: (i) => {
        const b = d.body!(i)
        b.pose!.legs[1]!.down = false
        b.pose!.legs[1]!.ankle = [1580, 1900]
        return b
      },
    }
    expect(modelIssues(never, second, body, 30).join()).toMatch(/off balance/)
  })

  it("finds nothing in Nikki's approved walk", () => {
    const w = drawn('walk-across')
    expect(modelIssues(w.module, w.range, body, file.fps)).toEqual([])
    expect(drawnIssues(w.module, w.range, w.travel, file.fps, body)).toEqual([])
  })

  // Found on 2026-12-26 in the approved karate. The owner chose: the stepping foot is fixed (it hangs as it
  // is carried and lands on its ball), and the stance's back ankle and hip, the standing ankle in the kick
  // and the drive into the kick are kept and marked as meant.
  it("finds nothing in Nikki's karate, and finds the kept choices once their marks are gone", () => {
    const k = drawn('karate')
    expect(drawnIssues(k.module, k.range, k.travel, file.fps, body)).toEqual([])
    const bare: DrawnAction = {
      ...k.module,
      body: (i) => ({ ...k.module.body!(i), meant: [] }),
    }
    const kept = modelIssues(bare, k.range, body, file.fps).join('\n')
    expect(kept).toMatch(/the near ankle pulls up 4\d\.\d degrees/)
    expect(kept).toMatch(/the near hip swings back 2\d\.\d degrees/)
    expect(kept).toMatch(/the far ankle pulls up 1\d\.\d degrees/)
    expect(kept).toMatch(
      /she is off balance at frame 29\d\d: her weight comes down \d+ px ahead of her feet/,
    )
  })

  it('carries a stepping foot inside what an ankle gives, clear of the floor', () => {
    const k = drawn('karate')
    for (let i = 0; i < 216; i++) {
      const b = k.module.body!(i)
      if (!b.pose || b.pose.legs[0]!.down) continue
      const a = solve(body, b.pose).angles['ankle-near']!
      expect(a, `frame ${i}`).toBeGreaterThan(-14.3)
      expect(k.module.track(i).near!.low, `frame ${i}`).toBeLessThan(0)
    }
  })
})
