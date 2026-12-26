// The human body model (WP 2.16; spec 07, 9.1): the joint ranges and body weights of human.yaml,
// and what they say about one pose of a character seen from the side: every joint's angle, where
// each joint is, the centre of her weight, and the ground her feet cover.
import { readFileSync } from 'node:fs'
import { parse as parseYaml } from 'yaml'

export type Sex = 'female' | 'male'
export const JOINTS = ['hip', 'knee', 'ankle', 'shoulder', 'elbow', 'wrist', 'neck'] as const
export type Joint = (typeof JOINTS)[number]
export const SEGMENTS = [
  'head',
  'trunk',
  'upper-arm',
  'forearm',
  'hand',
  'thigh',
  'shin',
  'foot',
] as const
export type Segment = (typeof SEGMENTS)[number]

/** A joint's range for one sex: degrees it bends its main way, and the other way. */
export interface Range {
  flex: number
  extend: number
}
export interface Human {
  joints: Record<Joint, Range>
  /** Percent of body mass, and the centre as a fraction from the part's first end to its second. */
  segments: Record<Segment, { mass: number; centre: number }>
}

type Pair = [number, number]
interface HumanFile {
  sources: Record<string, string>
  joints: Record<string, { flex: Pair; extend: Pair; source: string | string[] }>
  segments: Record<string, { mass: Pair; centre: Pair; source: string }>
}

export function readHumanFile(): HumanFile {
  return parseYaml(readFileSync(new URL('./human.yaml', import.meta.url), 'utf8')) as HumanFile
}

/** The model for one sex. */
export function human(sex: Sex): Human {
  const f = readHumanFile()
  const k = sex === 'female' ? 0 : 1
  const joints = Object.fromEntries(
    JOINTS.map((j) => {
      const r = f.joints[j]
      if (!r) throw new Error(`human.yaml has no joint ${j}`)
      return [j, { flex: r.flex[k], extend: r.extend[k] }]
    }),
  ) as Human['joints']
  const segments = Object.fromEntries(
    SEGMENTS.map((s) => {
      const r = f.segments[s]
      if (!r) throw new Error(`human.yaml has no segment ${s}`)
      return [s, { mass: r.mass[k], centre: r.centre[k] }]
    }),
  ) as Human['segments']
  return { joints, segments }
}

type P = [number, number]

/** A character's sizes seen from the side, in the drawing's pixels, facing right (body.json). */
export interface SideBody {
  sex: Sex
  /** How tall she would be as a person, metres, crown to ground: it turns pixels into metres for gravity. */
  height: number
  ground: number
  hip: P
  thigh: number
  shin: number
  /** From the ankle: the sole's depth, the heel and ball she rolls on, the shoe's back and toe. */
  foot: { sole: number; heel: number; ball: number; back: number; toe: number }
  shoulder: P
  upperArm: number
  forearm: number
  /** Wrist to knuckle. */
  hand: number
  /** Where the head turns on the trunk, and three points for the weights: all in the standing pose. */
  neck: P
  crown: P
  jaw: P
  nape: P
  /** Ranges narrower than the model's, by joint. */
  limits?: Partial<Record<Joint, Partial<Range>>>
}

export function readSideBody(file: string): SideBody {
  return JSON.parse(readFileSync(file, 'utf8')) as SideBody
}

/** The model's ranges with the character's own narrower ones; a wider one is an error. */
export function rangesOf(body: SideBody): Record<Joint, Range> {
  const base = human(body.sex).joints
  const out = { ...base }
  for (const j of JOINTS) {
    const own = body.limits?.[j]
    if (!own) continue
    for (const side of ['flex', 'extend'] as const) {
      const v = own[side]
      if (v === undefined) continue
      if (v > base[j][side]) {
        throw new Error(
          `the body file lets the ${j} ${side} ${v} degrees, more than a human's ${base[j][side]}`,
        )
      }
      out[j] = { ...out[j], [side]: v }
    }
  }
  return out
}

/** One pose seen from the side, as the drawing reports it (near side first in each pair). */
export interface SidePose {
  /** How far the trunk has moved from the standing pose, and its lean (forward is positive). */
  at: P
  lean: number
  /** The head on the trunk; chin down is positive. */
  neck: number
  legs: { hip: P; ankle: P; pitch: number; down: boolean }[]
  /** `shift` moves the shoulder forward; `swing`, `elbow`, `wrist` are the drawing's turns (back is positive). */
  arms: { shift: number; swing: number; elbow: number; wrist: number }[]
}

const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI
const SIDES = ['near', 'far'] as const

export interface Solved {
  /** Anatomical angles: flexing is positive, the other way negative. */
  angles: Record<string, number>
  points: Record<string, P>
  /** How far each ankle is from its hip, as a fraction of the leg's length. */
  reach: number[]
  /** The centre of her weight. */
  centre: P
  /** The ground her down feet cover, across the frame; null with both feet in the air. */
  support: [number, number] | null
}

/** Every joint of a pose: its angle and place, with the centre of weight and the feet's cover. */
export function solve(body: SideBody, pose: SidePose): Solved {
  const m = human(body.sex)
  const turn = (p: P, about: P, d: number): P => {
    const c = Math.cos(rad(d)),
      s = Math.sin(rad(d)),
      x = p[0] - about[0],
      y = p[1] - about[1]
    return [about[0] + x * c - y * s, about[1] + x * s + y * c]
  }
  // the trunk and what it carries lean about the hip, then move with it
  const T = (p: P): P => {
    const q = turn(p, body.hip, pose.lean)
    return [q[0] + pose.at[0], q[1] + pose.at[1]]
  }
  // a part hanging straight down, turned by d (back is positive, as the drawing turns it)
  const hang = (from: P, len: number, d: number): P => [
    from[0] - len * Math.sin(rad(d)),
    from[1] + len * Math.cos(rad(d)),
  ]
  const angles: Record<string, number> = { neck: pose.neck }
  const points: Record<string, P> = {
    hip: T(body.hip),
    nape: T(body.nape),
    crown: T(turn(body.crown, body.neck, pose.neck)),
    jaw: T(turn(body.jaw, body.neck, pose.neck)),
  }
  const reach: number[] = []
  const parts: { seg: Segment; a: P; b: P }[] = [
    { seg: 'head', a: points.crown!, b: points.jaw! },
    { seg: 'trunk', a: points.nape!, b: points.hip! },
  ]
  let support: [number, number] | null = null
  pose.legs.forEach((leg, k) => {
    const side = SIDES[k]!
    const dx = leg.ankle[0] - leg.hip[0],
      dy = leg.ankle[1] - leg.hip[1],
      full = Math.hypot(dx, dy),
      d = Math.min(full, (body.thigh + body.shin) * 0.9995)
    reach.push(full / (body.thigh + body.shin))
    // the knee is always in front: a knee does not fold forward
    const a = Math.acos(
      Math.min(1, Math.max(-1, (body.thigh ** 2 + d * d - body.shin ** 2) / (2 * body.thigh * d))),
    )
    const t = Math.atan2(dy, dx) - a
    const knee: P = [leg.hip[0] + body.thigh * Math.cos(t), leg.hip[1] + body.thigh * Math.sin(t)]
    const inner = Math.acos(
      Math.min(
        1,
        Math.max(-1, (body.thigh ** 2 + body.shin ** 2 - d * d) / (2 * body.thigh * body.shin)),
      ),
    )
    const thighForward = deg(Math.atan2(knee[0] - leg.hip[0], knee[1] - leg.hip[1]))
    const shinForward = deg(Math.atan2(knee[0] - leg.ankle[0], leg.ankle[1] - knee[1]))
    angles[`hip-${side}`] = thighForward + pose.lean
    angles[`knee-${side}`] = 180 - deg(inner)
    angles[`ankle-${side}`] = leg.pitch - shinForward
    const sole = (x: number): P => {
      const c = Math.cos(rad(leg.pitch)),
        s = Math.sin(rad(leg.pitch))
      return [leg.ankle[0] + x * c - body.foot.sole * s, leg.ankle[1] + x * s + body.foot.sole * c]
    }
    const back = sole(body.foot.back),
      toe = sole(body.foot.toe)
    points[`hip-${side}`] = leg.hip
    points[`knee-${side}`] = knee
    points[`ankle-${side}`] = leg.ankle
    points[`heel-${side}`] = back
    points[`toe-${side}`] = toe
    parts.push(
      { seg: 'thigh', a: leg.hip, b: knee },
      { seg: 'shin', a: knee, b: leg.ankle },
      { seg: 'foot', a: back, b: toe },
    )
    if (leg.down) {
      // a foot with its heel up stands on its ball and toes; one landing on its heel rolls flat
      const from = leg.pitch > 1 ? sole(body.foot.ball)[0] : back[0]
      const to = toe[0]
      support = support
        ? [Math.min(support[0], from), Math.max(support[1], to)]
        : [Math.min(from, to), Math.max(from, to)]
    }
  })
  pose.arms.forEach((arm, k) => {
    const side = SIDES[k]!
    const shoulder = T([body.shoulder[0] + arm.shift, body.shoulder[1]])
    const up = pose.lean + arm.swing,
      elbow = hang(shoulder, body.upperArm, up),
      wrist = hang(elbow, body.forearm, up + arm.elbow),
      knuckle = hang(wrist, body.hand, up + arm.elbow + arm.wrist)
    angles[`shoulder-${side}`] = -arm.swing
    angles[`elbow-${side}`] = -arm.elbow
    angles[`wrist-${side}`] = -arm.wrist
    points[`shoulder-${side}`] = shoulder
    points[`elbow-${side}`] = elbow
    points[`wrist-${side}`] = wrist
    parts.push(
      { seg: 'upper-arm', a: shoulder, b: elbow },
      { seg: 'forearm', a: elbow, b: wrist },
      { seg: 'hand', a: wrist, b: knuckle },
    )
  })
  let mass = 0,
    cx = 0,
    cy = 0
  for (const { seg, a, b } of parts) {
    const s = m.segments[seg]
    mass += s.mass
    cx += s.mass * (a[0] + (b[0] - a[0]) * s.centre)
    cy += s.mass * (a[1] + (b[1] - a[1]) * s.centre)
  }
  return { angles, points, reach, centre: [cx / mass, cy / mass], support }
}

/** A joint's name without its side: `knee-near` is a `knee`. */
export const jointOf = (name: string): Joint => name.split('-')[0] as Joint

const G = 9.81

/**
 * Whether a moving body is in balance (Hof, Gazendam and Sinke 2005, "The condition for dynamic
 * stability", Journal of Biomechanics 38): her centre of weight, carried on by its own speed, must
 * come down inside the ground her feet cover. That point is x + v / w0, with w0 = sqrt(g / l) and
 * l the height of the centre above the ground. `speed` is in pixels a second.
 */
export function carried(body: SideBody, centre: P, speed: number): number {
  const perMetre = (body.ground - body.crown[1]) / body.height
  const l = Math.max(0.1, (body.ground - centre[1]) / perMetre)
  return centre[0] + speed / Math.sqrt(G / l)
}
