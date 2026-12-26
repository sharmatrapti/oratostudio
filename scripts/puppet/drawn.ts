// An action drawn by a module of the character's source folder instead of posed from puppet.svg
// (spec 07, 9.1; WP 2.14): Nikki's walk seen from the side. The module draws each frame as an SVG
// with the tint zone in <g data-tint="1">, and says where the feet are, so the motion rules
// (D17) can be checked on every frame before one is written.
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { travelAt, type CharacterActionT } from '@oratostudio/scene-schema'
import type { ActionRange } from './keys.ts'
import { PuppetError } from './puppet-svg.ts'
import {
  carried,
  jointOf,
  rangesOf,
  solve,
  type Joint,
  type SideBody,
  type SidePose,
  type Solved,
} from './body/human.ts'

export interface DrawnFoot {
  /** Standing on the ground in this frame. */
  down: boolean
  /** Which part of the sole carries it; a foot may roll from one to the other. */
  contact: string
  /** Where that part is across the frame, in source pixels. */
  x: number
  /** Its lowest point under the ground line (negative is above). */
  low: number
  /** The sole's tilt and the knee's bend, in degrees. */
  pitch: number
  knee: number
}

/** The body on one frame, for the checks that came out of the owner's reviews (the lesson checks). */
export interface DrawnBody {
  /** The torso from upright, degrees; forward is positive. */
  lean: number
  /** The head from level, degrees, the lean included; nose down is positive. */
  head: number
  /** The hips, in source pixels with the travel added. */
  hip: [number, number]
  /** How far the near shoulder is turned forward, px. */
  shoulders: number
  /** Near arm, then far arm: the swing at the shoulder and the bend at the elbow, degrees. */
  arms: { swing: number; elbow: number }[]
  /** Points of the hair: how far each hangs from its place on the head, px. */
  hair: { rooted: boolean; dx: number; dy: number }[]
  /**
   * What this frame does on purpose that a check would report: `lean` (a bow, a strike),
   * `head`, `snap` (a kick), `balance`, or a joint by name (`ankle-near`). The module says why in
   * a comment, as `follow: false` does.
   */
  meant?: string[]
  /** Her joints once she is fully side-on, for the body model's checks (WP 2.16). */
  pose?: SidePose
}

export interface DrawnAction {
  /** Frame `i` of the action as an SVG; null is the puppet's home pose. */
  frame(i: number): string | null
  /** How far she has come at frame `i`, in source pixels. */
  travel(i: number): number
  track(i: number): Record<string, DrawnFoot>
  body?(i: number): DrawnBody
}

export function loadDrawn(file: string): DrawnAction {
  if (!existsSync(file)) throw new PuppetError(`no drawing module at ${file}`)
  const m = createRequire(import.meta.url)(resolve(file)) as Partial<DrawnAction>
  for (const name of ['frame', 'travel', 'track'] as const) {
    if (typeof m[name] !== 'function') throw new PuppetError(`${file} does not export ${name}()`)
  }
  return m as DrawnAction
}

/** The tint mask of a drawn frame: white in <g data-tint="1">, black elsewhere. */
export function maskOf(svg: string): string {
  const stack: boolean[] = []
  let first = true
  return svg.replace(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g, (whole, close, name, attrs, self) => {
    if (name === 'svg') {
      if (close || !first) return whole
      first = false
      return `${whole}<rect width="100%" height="100%" fill="black"/>`
    }
    const inside = stack.at(-1) ?? false
    if (name === 'g') {
      if (close) {
        stack.pop()
        return whole
      }
      if (!self) stack.push(inside || /data-tint="1"/.test(attrs))
    }
    if (close) return whole
    const colour = (name === 'g' ? (stack.at(-1) ?? false) : inside) ? 'white' : 'black'
    const painted = (attrs as string).replace(
      /\b(fill|stroke)="(?!none|transparent)[^"]*"/g,
      `$1="${colour}"`,
    )
    return `<${name}${painted}${self}>`
  })
}

/** How far a planted foot may drift, a shoe sink, and a joint's speed change in one frame. */
export const DRAWN_LIMITS = { slide: 1, sink: 1, jerk: 18, snap: 45, travel: 0.5 }

/**
 * The lesson checks' limits (spec 07, 9.1): each is a fault the owner named on review, measured.
 * Degrees and source pixels; `hairAlone` is frames, `landingKnee` to `elbow` hold for a walk.
 */
export const LESSON_LIMITS = {
  lean: 6,
  head: 8,
  rooted: 1,
  hairAlone: 12,
  landingKnee: 12,
  stanceKnee: 10,
  shoulders: 20,
  armSwing: 30,
  elbow: 6,
}

/** The faults the owner has named before, found by measuring: posture, hair, and how a walk steps. */
export function lessonIssues(
  drawn: DrawnAction,
  a: ActionRange,
  travel: CharacterActionT['travel'],
): string[] {
  if (!drawn.body) {
    return [
      'the drawing does not say where the body is (body(i)), so posture, hair and steps are not checked',
    ]
  }
  const L = LESSON_LIMITS
  const out: string[] = []
  const count = a.frames[1] - a.frames[0] + 1
  const [l0, l1] = (a.loop ?? a.frames).map((f) => f - a.frames[0]) as [number, number]
  const no = (i: number) => a.frames[0] + i
  const bodies = Array.from({ length: count }, (_, i) => drawn.body!(i))
  const meant = (i: number, what: string) => bodies[i]!.meant?.includes(what) ?? false
  const worst = (value: (i: number) => number, skip: string) => {
    let w = { v: 0, i: -1 }
    for (let i = 0; i < count; i++) {
      const v = Math.abs(value(i))
      if (!meant(i, skip) && v > w.v) w = { v, i }
    }
    return w
  }
  const lean = worst((i) => bodies[i]!.lean, 'lean')
  if (lean.v > L.lean) {
    out.push(
      `her body leans ${lean.v.toFixed(1)} degrees at frame ${no(lean.i)} (allowed ${L.lean}): shoulders belong over the hips`,
    )
  }
  const head = worst((i) => bodies[i]!.head, 'head')
  if (head.v > L.head) {
    out.push(
      `her head is tipped ${head.v.toFixed(1)} degrees at frame ${no(head.i)} (allowed ${L.head}): the chin stays level`,
    )
  }
  const root = worst(
    (i) =>
      Math.max(0, ...bodies[i]!.hair.filter((h) => h.rooted).map((h) => Math.hypot(h.dx, h.dy))),
    '',
  )
  if (root.v > L.rooted) {
    out.push(
      `hair on the crown or round the face moves ${root.v.toFixed(1)} px on her head at frame ${no(root.i)}: it is rooted, only the ends sway`,
    )
  }
  // Hair may only move after the body has: ends that sway on a still body read as a wig.
  const ends = (i: number) => bodies[i]!.hair.filter((h) => !h.rooted)
  const moved = (i: number) => {
    const b = bodies[i]!
    const p = bodies[i - 1]!
    return (
      Math.hypot(b.hip[0] - p.hip[0], b.hip[1] - p.hip[1]) +
      Math.abs(b.lean - p.lean) * 5 +
      Math.abs(b.shoulders - p.shoulders)
    )
  }
  for (let i = L.hairAlone + 1; i < count; i++) {
    const now = ends(i)
    const was = ends(i - 1)
    const speed = Math.max(
      0,
      ...now.map((h, k) => Math.hypot(h.dx - was[k]!.dx, h.dy - was[k]!.dy)),
    )
    if (speed <= 2) continue
    let lately = 0
    for (let k = i - L.hairAlone; k <= i; k++) lately = Math.max(lately, moved(k))
    if (lately < 0.5) {
      out.push(
        `her hair moves at frame ${no(i)} while her body has been still for ${L.hairAlone} frames`,
      )
      break
    }
  }
  if (!travel || travel.loop <= 0) return out
  // A walk: each leg lands nearly straight and straightens again under her; nothing above is locked.
  const tracks = Array.from({ length: count }, (_, i) => drawn.track(i))
  const loop = Array.from({ length: l1 - l0 + 1 }, (_, k) => l0 + k)
  for (const foot of Object.keys(tracks[0]!)) {
    const f = (k: number) => tracks[loop[(k + loop.length) % loop.length]!]![foot]!
    let least = { v: Infinity, i: 0 }
    loop.forEach((i, k) => {
      const here = f(k)
      if (!here.down) return
      if (here.knee < least.v) least = { v: here.knee, i }
      if (!f(k - 1).down && here.knee > L.landingKnee) {
        out.push(
          `the ${foot} knee is bent ${here.knee.toFixed(0)} degrees as the foot lands at frame ${no(i)} (allowed ${L.landingKnee}): a step lands on a nearly straight leg`,
        )
      }
    })
    if (least.v > L.stanceKnee && least.v < Infinity) {
      out.push(
        `the ${foot} leg never straightens while it carries her: least bend ${least.v.toFixed(0)} degrees, at frame ${no(least.i)} (allowed ${L.stanceKnee})`,
      )
    }
  }
  const range = (value: (b: DrawnBody) => number) => {
    const v = loop.map((i) => value(bodies[i]!))
    return Math.max(...v) - Math.min(...v)
  }
  if (range((b) => b.shoulders) < L.shoulders) {
    out.push(
      `her shoulders turn only ${range((b) => b.shoulders).toFixed(0)} px through a stride (at least ${L.shoulders}): a locked body reads as stiff`,
    )
  }
  ;['near', 'far'].forEach((name, k) => {
    const swing = range((b) => b.arms[k]!.swing)
    const elbow = range((b) => b.arms[k]!.elbow)
    if (swing < L.armSwing) {
      out.push(
        `the ${name} arm swings only ${swing.toFixed(0)} degrees through a stride (at least ${L.armSwing})`,
      )
    }
    if (elbow < L.elbow) {
      out.push(
        `the ${name} elbow bends only ${elbow.toFixed(0)} degrees through a stride (at least ${L.elbow})`,
      )
    }
  })
  return out
}

/**
 * The body model's allowances (spec 07, 9.1): degrees a joint may pass its range, how far a leg may
 * be asked to reach (1 is its length), how far her carried weight may come down outside her feet
 * (a fraction of her leg), and how soon a foot in the air must land to count as ground (seconds).
 */
export const MODEL_LIMITS = { joint: 0.5, reach: 1.005, balance: 0.05, landing: 0.5 }

const BENDS: Record<Joint, [string, string]> = {
  hip: ['swings forward', 'swings back'],
  knee: ['bends', 'bends the wrong way'],
  ankle: ['points down', 'pulls up'],
  shoulder: ['lifts forward', 'reaches back'],
  elbow: ['bends', 'bends the wrong way'],
  wrist: ['bends in', 'bends back'],
  neck: ['nods down', 'tips back'],
}

/**
 * What the human body model (scripts/puppet/body) finds wrong in a side view: a joint past the
 * range a person has, a leg asked to reach past its length, and weight that is not over her feet.
 */
export function modelIssues(
  drawn: DrawnAction,
  a: ActionRange,
  body: SideBody,
  fps: number,
): string[] {
  if (!drawn.body) return []
  const M = MODEL_LIMITS
  const out: string[] = []
  const count = a.frames[1] - a.frames[0] + 1
  const no = (i: number) => a.frames[0] + i
  const at = Array.from({ length: count }, (_, i) => {
    const b = drawn.body!(i)
    return b.pose
      ? { pose: b.pose, s: solve(body, b.pose), meant: b.meant ?? [], x: drawn.travel(i) }
      : null
  })
  if (at.every((f) => !f)) {
    return ['the drawing does not give her joints (body(i).pose), so the body model checks nothing']
  }
  const ranges = rangesOf(body)
  const worst: Record<string, { over: number; v: number; i: number; way: 0 | 1 }> = {}
  let far = { v: 0, i: 0, side: '' }
  at.forEach((f, i) => {
    if (!f) return
    for (const [name, v] of Object.entries(f.s.angles)) {
      if (f.meant.includes(name)) continue
      const r = ranges[jointOf(name)]
      const over = v > 0 ? v - r.flex : -v - r.extend
      if (over > M.joint && over > (worst[name]?.over ?? 0)) {
        worst[name] = { over, v: Math.abs(v), i, way: v > 0 ? 0 : 1 }
      }
    }
    f.s.reach.forEach((v, k) => {
      if (v > far.v) far = { v, i, side: k ? 'far' : 'near' }
    })
  })
  for (const [name, w] of Object.entries(worst)) {
    const joint = jointOf(name)
    const r = ranges[joint]
    out.push(
      `the ${name.split('-')[1] ?? ''} ${joint} ${BENDS[joint][w.way]} ${w.v.toFixed(1)} degrees at frame ${no(w.i)}; a person's goes ${(w.way ? r.extend : r.flex).toFixed(1)}`.replace(
        'the  ',
        'the ',
      ),
    )
  }
  if (far.v > M.reach) {
    out.push(
      `the ${far.side} leg is asked to reach ${((far.v - 1) * 100).toFixed(1)} percent past its length at frame ${no(far.i)}`,
    )
  }
  // balance: where her weight comes down, against the ground her feet cover or are about to
  const leg = body.thigh + body.shin
  const soon = Math.round(M.landing * fps)
  let run: { from: number; to: number; worst: number; i: number } | null = null
  const close = () => {
    if (!run) return
    const n = run.to - run.from + 1
    out.push(
      `she is off balance at frame ${no(run.i)}: her weight comes down ${Math.abs(run.worst).toFixed(0)} px ${run.worst > 0 ? 'ahead of' : 'behind'} her feet (${n} frame${n > 1 ? 's' : ''} from ${no(run.from)})`,
    )
    run = null
  }
  at.forEach((f, i) => {
    if (!f || f.meant.includes('balance')) return close()
    const p = at[i - 1] ?? f,
      q = at[i + 1] ?? f
    const steps = (p === f ? 0 : 1) + (q === f ? 0 : 1)
    const speed = steps ? ((q.s.centre[0] + q.x - p.s.centre[0] - p.x) / steps) * fps : 0
    const x = carried(body, f.s.centre, speed) + f.x
    let span: [number, number] | null = f.s.support
      ? [f.s.support[0] + f.x, f.s.support[1] + f.x]
      : null
    f.pose.legs.forEach((l, k) => {
      if (l.down) return
      for (let j = i + 1; j <= Math.min(count - 1, i + soon); j++) {
        const g = at[j]
        if (!g) break
        if (!g.pose.legs[k]!.down) continue
        const only: Solved = solve(body, {
          ...g.pose,
          legs: g.pose.legs.map((v, n) => ({ ...v, down: n === k })),
        })
        const [s0, s1] = only.support!
        span = span
          ? [Math.min(span[0], s0 + g.x), Math.max(span[1], s1 + g.x)]
          : [s0 + g.x, s1 + g.x]
        break
      }
    })
    if (!span) return close() // both feet in the air: a jump is not judged here
    const off = x < span[0] ? x - span[0] : x > span[1] ? x - span[1] : 0
    if (Math.abs(off) <= M.balance * leg) return close()
    if (!run) run = { from: i, to: i, worst: off, i }
    else
      run =
        Math.abs(off) > Math.abs(run.worst) ? { ...run, to: i, worst: off, i } : { ...run, to: i }
    if (i === count - 1) close()
  })
  close()
  return out
}

/** Every motion rule the drawing breaks, as sentences with the frame in them. */
export function drawnIssues(
  drawn: DrawnAction,
  a: ActionRange,
  travel: CharacterActionT['travel'],
  fps: number,
  body?: SideBody,
): string[] {
  const out: string[] = []
  const count = a.frames[1] - a.frames[0] + 1
  const [l0, l1] = (a.loop ?? a.frames).map((f) => f - a.frames[0]) as [number, number]
  const no = (i: number) => a.frames[0] + i
  if (travel) {
    const walk = { travel, intro: l0 / fps, loop: (l1 - l0 + 1) / fps }
    for (let i = 0; i < count; i++) {
      const [kind, from, base] =
        i < l0
          ? (['intro', 0, 0] as const)
          : i <= l1
            ? (['loop', l0, travel.intro] as const)
            : (['exit', l1 + 1, travel.intro + travel.loop] as const)
      const app = base + travelAt(walk, kind, (i - from) / fps)
      const off = Math.abs(app - drawn.travel(i))
      if (off > DRAWN_LIMITS.travel) {
        out.push(
          `at frame ${no(i)} the drawing has come ${drawn.travel(i).toFixed(1)} px but actions.yaml's travel moves her ${app.toFixed(1)} px`,
        )
        break
      }
    }
  }
  const tracks = Array.from({ length: count }, (_, i) => drawn.track(i))
  for (const foot of Object.keys(tracks[0]!)) {
    const at = tracks.map((t) => t[foot]!)
    let spot: { contact: string; x: number } | null = null
    let slid = false
    at.forEach((f, i) => {
      if (f.low > DRAWN_LIMITS.sink) {
        out.push(`the ${foot} foot is ${f.low.toFixed(1)} px below the ground at frame ${no(i)}`)
      }
      if (!f.down) {
        spot = null
        slid = false
        return
      }
      const x = f.x + drawn.travel(i)
      if (!spot || spot.contact !== f.contact) spot = { contact: f.contact, x }
      else if (!slid && Math.abs(x - spot.x) > DRAWN_LIMITS.slide) {
        slid = true
        out.push(
          `the ${foot} foot slides ${(x - spot.x).toFixed(1)} px while it is down, at frame ${no(i)}`,
        )
      }
    })
    for (const joint of ['pitch', 'knee'] as const) {
      const jerk = (p: number, q: number, r: number) =>
        Math.abs(at[r]![joint] - 2 * at[q]![joint] + at[p]![joint])
      let worst = { v: 0, i: 0 }
      for (let i = 1; i < count - 1; i++) {
        const v = jerk(i - 1, i, i + 1)
        if (v > worst.v) worst = { v, i }
      }
      const wrap = jerk(l1 - 1, l1, l0)
      if (wrap > worst.v) worst = { v: wrap, i: l1 }
      const allowed =
        joint === 'knee' && (drawn.body?.(worst.i).meant?.includes('snap') ?? false)
          ? DRAWN_LIMITS.snap
          : DRAWN_LIMITS.jerk
      if (worst.v > allowed) {
        out.push(
          `the ${foot} ${joint === 'knee' ? 'knee' : 'foot'} jerks ${worst.v.toFixed(1)} degrees at frame ${no(worst.i)} (allowed ${allowed})`,
        )
      }
    }
  }
  const model = body ? modelIssues(drawn, a, body, fps) : []
  return [...out, ...lessonIssues(drawn, a, travel), ...model]
}
