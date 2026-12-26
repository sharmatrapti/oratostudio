import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  drawnIssues,
  lessonIssues,
  loadDrawn,
  maskOf,
  type DrawnAction,
  type DrawnBody,
} from './drawn.ts'
import { loadPuppet } from './render-puppet.ts'

// WP 2.14: Nikki's walk across the frame is drawn by a module; the motion rules read its feet.
const src = join(import.meta.dirname, '../../art/nikki')
const { file, actions } = loadPuppet(src)
const entry = file.actions['walk-across']!
const range = actions.find((a) => a.name === 'walk-across')!
const walk = loadDrawn(join(src, entry.drawn!))
const issues = (d: DrawnAction, travel = entry.travel) => drawnIssues(d, range, travel, file.fps)
type Foot = ReturnType<DrawnAction['track']>[string]
const broken = (change: (i: number, foot: Foot) => Partial<Foot>): DrawnAction => ({
  ...walk,
  frame: walk.frame,
  travel: walk.travel,
  track: (i) => {
    const t = walk.track(i)
    return { ...t, near: { ...t.near!, ...change(i, t.near!) } }
  },
})

describe('an action drawn by a module', () => {
  it("keeps every motion rule on Nikki's walk", () => {
    expect(issues(walk)).toEqual([])
  })
  it('finds a planted foot that slides, a shoe in the floor and a knee that snaps', () => {
    expect(issues(broken((i, f) => ({ x: f.x + (f.down ? i * 0.5 : 0) }))).join()).toMatch(
      /near foot slides/,
    )
    expect(issues(broken((i) => (i === 30 ? { low: 6 } : {})))).toEqual([
      'the near foot is 6.0 px below the ground at frame 2631',
    ])
    expect(issues(broken((i, f) => (i === 25 ? { knee: f.knee + 15 } : {}))).join()).toMatch(
      /near knee jerks .* at frame 2626/,
    )
  })
  it('finds a travel that is not the distance the feet walk', () => {
    expect(issues(walk, { ...entry.travel!, loop: 1000 }).join()).toMatch(/has come/)
  })
  it('starts and ends on the home pose and draws the frames between', () => {
    expect([walk.frame(0), walk.frame(73)]).toEqual([null, null])
    expect(walk.frame(1)).toContain('<svg')
  })
  it('makes the tint mask: white in the tint zone, black elsewhere', () => {
    const m = maskOf(
      '<svg a="1"><g fill="#123"><circle r="1"/></g><g data-tint="1"><g><path fill="none" stroke="#456"/></g></g><path fill="#789"/></svg>',
    )
    expect(m).toBe(
      '<svg a="1"><rect width="100%" height="100%" fill="black"/><g fill="black"><circle r="1"/></g><g data-tint="1"><g><path fill="none" stroke="white"/></g></g><path fill="black"/></svg>',
    )
  })
})

// The lesson checks: each fault the owner named on review, planted and found (docs/09, spec 9.1).
describe("Nikki's karate", () => {
  const k = loadDrawn(join(src, file.actions.karate!.drawn!))
  const r = actions.find((a) => a.name === 'karate')!
  const count = r.frames[1] - r.frames[0] + 1
  it('keeps every motion rule and every lesson check, in place', () => {
    expect(file.actions.karate!.travel).toBeUndefined()
    expect(drawnIssues(k, r, undefined, file.fps)).toEqual([])
  })
  it('keeps the front foot where it is from the first frame to the last', () => {
    const xs = Array.from({ length: count }, (_, i) => k.track(i).far!)
    expect(xs.every((f) => f.down)).toBe(true)
    expect(Math.max(...xs.map((f) => f.x)) - Math.min(...xs.map((f) => f.x))).toBeLessThan(0.01)
  })
  it('leans and snaps on purpose only in the bows and the kick', () => {
    const meant = Array.from({ length: count }, (_, i) => k.body!(i).meant ?? [])
    expect(meant.filter((m) => m.includes('snap')).length).toBe(15)
    expect(meant.filter((m) => m.includes('head')).length).toBe(58)
    // without the marks the checks do find the bow and the kick
    const bare = { ...k, body: (i: number) => ({ ...k.body!(i), meant: [] }) }
    expect(drawnIssues(bare, r, undefined, file.fps).join(' ')).toMatch(/lean/)
  })
})

describe('the lesson checks', () => {
  const lessons = (d: DrawnAction) => lessonIssues(d, range, entry.travel)
  const posed = (change: (i: number, b: DrawnBody) => Partial<DrawnBody>): DrawnAction => ({
    ...walk,
    body: (i) => {
      const b = walk.body!(i)
      return { ...b, ...change(i, b) }
    },
  })
  it("finds nothing in Nikki's approved walk", () => {
    expect(lessons(walk)).toEqual([])
  })
  it('finds a body bent forward and a head off level, unless the frame means it', () => {
    expect(lessons(posed((i) => (i === 30 ? { lean: 14 } : {})))).toEqual([
      'her body leans 14.0 degrees at frame 2631 (allowed 6): shoulders belong over the hips',
    ])
    expect(lessons(posed((i) => (i === 30 ? { head: -11 } : {}))).join()).toMatch(
      /head is tipped 11.0 degrees at frame 2631/,
    )
    expect(lessons(posed((i) => (i === 30 ? { lean: 14, meant: ['lean'] } : {})))).toEqual([])
  })
  it('finds hair that slides on her head, and hair that moves on a still body', () => {
    const slid = posed((i, b) => ({ hair: b.hair.map((h) => ({ ...h, dx: h.dx + 4 })) }))
    expect(lessons(slid).join()).toMatch(/hair on the crown or round the face moves 4.0 px/)
    const still = posed((i, b) => ({
      lean: 0,
      head: 0,
      hip: [0, 1190],
      shoulders: 0,
      hair: b.hair.map((h) => (h.rooted ? h : { ...h, dx: (i % 2) * 6 })),
    }))
    expect(lessons(still).join()).toMatch(/hair moves at frame \d+ while her body has been still/)
  })
  it('finds legs that stay bent and an upper body that is locked', () => {
    const bent: DrawnAction = {
      ...walk,
      track: (i) => {
        const t = walk.track(i)
        return Object.fromEntries(
          Object.entries(t).map(([k, f]) => [k, { ...f, knee: f.knee + 20 }]),
        )
      },
    }
    const found = lessons(bent).join('\n')
    expect(found).toMatch(/near knee is bent \d+ degrees as the foot lands/)
    expect(found).toMatch(/far leg never straightens while it carries her/)
    const locked = posed(() => ({
      shoulders: 0,
      arms: [0, 0].map(() => ({ swing: 5, elbow: -10 })),
    }))
    expect(lessons(locked)).toEqual([
      'her shoulders turn only 0 px through a stride (at least 20): a locked body reads as stiff',
      'the near arm swings only 0 degrees through a stride (at least 30)',
      'the near elbow bends only 0 degrees through a stride (at least 6)',
      'the far arm swings only 0 degrees through a stride (at least 30)',
      'the far elbow bends only 0 degrees through a stride (at least 6)',
    ])
  })
  it('says so when a drawing does not report its body', () => {
    const bare: DrawnAction = { frame: walk.frame, travel: walk.travel, track: walk.track }
    expect(lessons(bare).join()).toMatch(/does not say where the body is/)
  })
})
