import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { drawnIssues, loadDrawn, maskOf, type DrawnAction } from './drawn.ts'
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
