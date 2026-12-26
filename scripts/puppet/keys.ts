// actions.puppet.yaml (spec 07, 9.1; WP 2.6): the keys that pose the puppet, per action, in the
// same Blender frames actions.yaml names. A key is {at, part, rotate, x, y, scale, ease}; a
// shape step is {at, part, shape}; a spring names a part that follows its own motion through
// the frame with a damped lag (the curls); a target is {at, limb, side, lift, turn} and places
// the end of a limb defined under `limbs` (WP 2.12); a contact is {part, from, to} and reports
// a part that slides while it should hold. Every action's first and last frame is the home
// pose: the poser keys it there itself and refuses a key that says otherwise.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import { nearest } from '@oratostudio/scene-schema'
import { human, SEGMENTS } from './body/human.ts'
import { follow, springFor } from './follow.ts'
import { solveLimb, type LimbGeometry } from './limbs.ts'
import {
  HOME,
  partName,
  PuppetError,
  shapeName,
  worldPivot,
  worldPoint,
  type PartPose,
  type Pose,
  type PuppetDoc,
} from './puppet-svg.ts'

// `fall` and `rise` are gravity's own curves (a body dropping gains speed all the way down, one
// going up loses it all the way), the same shapes as `in` and `out` and named for what they are
// used for; `land` arrives, sinks a little past its key under its weight and comes back to it.
const Ease = z.enum(['linear', 'in', 'out', 'in-out', 'fall', 'rise', 'land'])
export type EaseT = z.infer<typeof Ease>

const Key = z
  .object({
    at: z.number().int().min(0),
    part: z.string(),
    rotate: z.number().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    scale: z.number().positive().optional(),
    scaleX: z.number().positive().optional(),
    scaleY: z.number().positive().optional(),
    ease: Ease.optional(),
  })
  .strict()

const Step = z.object({ at: z.number().int().min(0), part: z.string(), shape: z.string() }).strict()

const Spring = z
  .object({
    part: z.string(),
    /** Degrees of lag per pixel of the part's sideways motion per frame. */
    gain: z.number().default(0.6),
    stiffness: z.number().min(0).max(1).default(0.25),
    damping: z.number().min(0).max(1).default(0.7),
    /** Frames over which the lag fades in after an action's start and out before its end. */
    settle: z.number().int().min(1).default(8),
  })
  .strict()

/** A limb whose end is placed and whose joint follows (limbs.ts; WP 2.12). */
const Limb = z
  .object({
    /** The part from the hip to the knee; its pivot is the hip. Redrawn each frame. */
    upper: z.string(),
    /** The part from the knee down, beside `upper` in the same group; its pivot is the knee. */
    lower: z.string(),
    /** The foot or hand inside `lower`; its pivot is the point a target places. */
    end: z.string(),
    /** A part inside `lower`, at the knee, that the joint is drawn in, over `lower`. */
    cap: z.string().optional(),
    hipRadius: z.number().positive(),
    kneeRadius: z.number().positive(),
    fill: z.string(),
    shade: z.number().min(0).max(1).default(0),
  })
  .strict()

/** Where a limb's end is at a frame: px to screen right and up from home, and the lower part's turn. */
const Target = z
  .object({
    at: z.number().int().min(0),
    limb: z.string(),
    side: z.number().optional(),
    lift: z.number().optional(),
    turn: z.number().optional(),
    ease: Ease.optional(),
  })
  .strict()

/** A part that must stay where it is over a run of frames: a planted foot, a resting hand. */
const Contact = z
  .object({
    part: z.string(),
    from: z.number().int().min(0),
    to: z.number().int().min(0),
    /** How far its pivot may drift from where it was at `from`, px. */
    tolerance: z.number().min(0).default(1),
  })
  .strict()

/**
 * Follow-through for the joints (follow.ts; WP 2.12): each part listed takes a weight (percent of
 * body mass) and its turn chases its keys through a spring, in every action unless the action
 * sets `follow: false`. A puppet with no weights is unchanged.
 */
const Follow = z
  .object({
    weights: z.record(z.number().min(0)).default({}),
    /** Whether an action follows through unless it says otherwise. On: the rule is for every action. */
    default: z.boolean().default(true),
    /** How loose the whole figure is: 0 none, 1 the default. */
    strength: z.number().min(0).max(2).default(1),
    settle: z.number().int().min(1).default(6),
  })
  .strict()

/** How far a joint may turn from its home pose, degrees: [least, most]. */
const Limit = z.object({ rotate: z.tuple([z.number(), z.number()]) }).strict()

/**
 * Balance (spec 9.1): the figure's weight as points carried by its parts, and the feet that can
 * bear it. Her centre of weight must stay over the feet that are on the floor, or over a seat.
 */
const Balance = z
  .object({
    /** Whose body the weights are read for, from the human body model (scripts/puppet/body/human.yaml). */
    sex: z.enum(['female', 'male']).default('female'),
    /**
     * A share of the body's weight at a point drawn in a part's own coordinates. The share comes from
     * the human body model: `segment` names the model's segment and `share` the part of it this point
     * carries (1 unless a segment is drawn as several parts). A `weight` written out is for a figure
     * that is not a person.
     */
    masses: z.array(
      z
        .object({
          part: z.string(),
          segment: z.enum(SEGMENTS).optional(),
          share: z.number().positive().max(1).default(1),
          weight: z.number().positive().optional(),
          at: z.tuple([z.number(), z.number()]),
        })
        .strict()
        .refine((m) => (m.segment === undefined) !== (m.weight === undefined), {
          message:
            'give either segment (its weight is read from the body model) or weight, not both',
        }),
    ),
    feet: z.array(z.string()),
    /** Half the width of a foot's footprint, px. */
    halfWidth: z.number().positive().default(80),
    /** A foot within this many px of its home height is on the floor. */
    floor: z.number().min(0).default(6),
    /** How far outside her support the centre of weight may go before it is reported, px. */
    margin: z.number().min(0).default(40),
  })
  .strict()

export const PuppetKeys = z
  .object({
    springs: z.array(Spring).default([]),
    limits: z.record(Limit).default({}),
    balance: Balance.transform((b) => {
      const model = human(b.sex).segments
      return {
        ...b,
        masses: b.masses.map((m) => ({
          part: m.part,
          at: m.at,
          weight: m.segment ? model[m.segment].mass * m.share : m.weight!,
        })),
      }
    }).optional(),
    follow: Follow.default({}),
    limbs: z.record(Limb).default({}),
    /**
     * How the mouth speaks (D18): the part, the shape it rests in, and the shapes it runs
     * through while speaking, each held for a number of frames, over and over.
     */
    speech: z
      .object({
        part: z.string(),
        still: z.string(),
        moving: z.array(z.tuple([z.string(), z.number().int().positive()])).min(2),
      })
      .strict()
      .optional(),
    actions: z.record(
      z
        .object({
          keys: z.array(Key).default([]),
          shapes: z.array(Step).default([]),
          targets: z.array(Target).default([]),
          contacts: z.array(Contact).default([]),
          /** Turn follow-through on for this action; `hold` names parts that keep to their keys. */
          /** A seat that bears her weight over a run of frames: its span across the frame, px. */
          seat: z
            .object({
              from: z.number().int(),
              to: z.number().int(),
              x: z.tuple([z.number(), z.number()]),
            })
            .strict()
            .optional(),
          /** Follow-through for this action, when it should differ from `follow.default`. */
          follow: z.boolean().optional(),
          hold: z.array(z.string()).default([]),
        })
        .strict(),
    ),
  })
  .strict()

export type PuppetKeysT = z.infer<typeof PuppetKeys>
export type KeyT = z.infer<typeof Key>

function issues(e: z.ZodError): string[] {
  return e.issues.map((i) => {
    const path = i.path.map((p) => (typeof p === 'number' ? `[${p}]` : p)).join('.')
    return path ? `${path}: ${i.message}` : i.message
  })
}

export function parsePuppetKeys(raw: unknown, file = 'actions.puppet.yaml'): PuppetKeysT {
  const r = PuppetKeys.safeParse(raw)
  if (!r.success) throw new PuppetError(`${file}:\n  ${issues(r.error).join('\n  ')}`)
  return r.data
}

/** Read and check actions.puppet.yaml; messages name the field. */
export function readPuppetKeys(file: string): PuppetKeysT {
  let raw: unknown
  try {
    raw = parseYaml(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new PuppetError(`${basename(file)}: not valid YAML: ${(e as Error).message}`)
  }
  return parsePuppetKeys(raw, basename(file))
}

// ---- interpolation

export const CHANNELS = ['rotate', 'x', 'y', 'scaleX', 'scaleY'] as const
export type Channel = (typeof CHANNELS)[number]

export function ease(kind: EaseT, t: number): number {
  switch (kind) {
    case 'linear':
      return t
    case 'in':
    case 'fall':
      return t * t
    case 'out':
    case 'rise':
      return 1 - (1 - t) * (1 - t)
    case 'land': {
      // reaches the key at about two thirds of the way, passes it by about 8 percent, returns
      const c = 1.4
      const u = t - 1
      return 1 + (c + 1) * u * u * u + c * u * u
    }
    case 'in-out':
      return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) * (-2 * t + 2)) / 2
  }
}

interface TrackKey {
  at: number
  value: number
  ease: EaseT
}

/** The value of one channel at a frame: linear between keys, eased by the key being reached. */
export function valueAt(track: TrackKey[], frame: number): number {
  const first = track[0]!
  if (frame <= first.at) return first.value
  for (let i = 1; i < track.length; i++) {
    const k = track[i]!
    if (frame <= k.at) {
      const p = track[i - 1]!
      const t = (frame - p.at) / (k.at - p.at)
      return p.value + (k.value - p.value) * ease(k.ease, t)
    }
  }
  return track[track.length - 1]!.value
}

export interface ActionRange {
  name: string
  frames: [number, number]
  /** The part that repeats; follow-through keeps its last frame flowing into its first. */
  loop?: [number, number]
}

type Tracks = Map<string, Map<Channel, TrackKey[]>>

function buildTracks(doc: PuppetDoc, action: ActionRange, keys: KeyT[]): Tracks {
  const [a, b] = action.frames
  const tracks: Tracks = new Map()
  keys.forEach((k, i) => {
    const where = `actions.${action.name}.keys[${i}]`
    try {
      partName(doc, k.part)
    } catch (e) {
      throw new PuppetError(`${where}: ${(e as Error).message}`)
    }
    if (k.at < a || k.at > b) {
      throw new PuppetError(`${where}: at ${k.at} is outside frames ${a}..${b} of ${action.name}`)
    }
    const values: Partial<Record<Channel, number>> = {}
    if (k.rotate !== undefined) values.rotate = k.rotate
    if (k.x !== undefined) values.x = k.x
    if (k.y !== undefined) values.y = k.y
    if (k.scale !== undefined) {
      values.scaleX = k.scale
      values.scaleY = k.scale
    }
    if (k.scaleX !== undefined) values.scaleX = k.scaleX
    if (k.scaleY !== undefined) values.scaleY = k.scaleY
    if (Object.keys(values).length === 0) {
      throw new PuppetError(
        `${where}: a key needs at least one of rotate, x, y, scale, scaleX, scaleY`,
      )
    }
    let byChannel = tracks.get(k.part)
    if (!byChannel) tracks.set(k.part, (byChannel = new Map()))
    for (const [ch, value] of Object.entries(values) as [Channel, number][]) {
      let t = byChannel.get(ch)
      if (!t) byChannel.set(ch, (t = []))
      if (t.some((x) => x.at === k.at)) {
        throw new PuppetError(`${where}: ${k.part}.${ch} is keyed twice at frame ${k.at}`)
      }
      t.push({ at: k.at, value, ease: k.ease ?? 'in-out' })
    }
  })
  for (const [part, byChannel] of tracks) {
    for (const [ch, t] of byChannel) {
      t.sort((x, y) => x.at - y.at)
      const home = HOME[ch]
      for (const end of [a, b]) {
        const k = t.find((x) => x.at === end)
        if (k && k.value !== home) {
          throw new PuppetError(
            `actions.${action.name}.keys: ${part}.${ch} at frame ${end} is ${k.value}; the ${end === a ? 'first' : 'last'} frame must be the home pose (${home})`,
          )
        }
        if (!k) t.push({ at: end, value: home, ease: 'in-out' })
      }
      t.sort((x, y) => x.at - y.at)
    }
  }
  return tracks
}

interface ShapeTrack {
  part: string
  steps: { at: number; shape: string }[]
}

function buildShapes(
  doc: PuppetDoc,
  action: ActionRange,
  steps: PuppetKeysT['actions'][string]['shapes'],
): ShapeTrack[] {
  const [a, b] = action.frames
  const byPart = new Map<string, ShapeTrack>()
  steps.forEach((s, i) => {
    const where = `actions.${action.name}.shapes[${i}]`
    try {
      shapeName(doc, s.part, s.shape)
    } catch (e) {
      throw new PuppetError(`${where}: ${(e as Error).message}`)
    }
    if (s.at < a || s.at > b) {
      throw new PuppetError(`${where}: at ${s.at} is outside frames ${a}..${b} of ${action.name}`)
    }
    const dflt = doc.parts.get(s.part)!.shapes[0]!
    if (s.at === b && s.shape !== dflt) {
      throw new PuppetError(
        `${where}: ${s.part} is "${s.shape}" at the last frame ${b}; the last frame must show the default shape "${dflt}"`,
      )
    }
    let t = byPart.get(s.part)
    if (!t) byPart.set(s.part, (t = { part: s.part, steps: [] }))
    if (t.steps.some((x) => x.at === s.at)) {
      throw new PuppetError(`${where}: ${s.part} is stepped twice at frame ${s.at}`)
    }
    t.steps.push({ at: s.at, shape: s.shape })
  })
  for (const t of byPart.values()) t.steps.sort((x, y) => x.at - y.at)
  return [...byPart.values()]
}

function shapeAt(doc: PuppetDoc, t: ShapeTrack, frame: number, last: number): string {
  const dflt = doc.parts.get(t.part)!.shapes[0]!
  if (frame === last) return dflt
  let shown = dflt
  for (const s of t.steps) {
    if (s.at <= frame) shown = s.shape
    else break
  }
  return shown
}

/** The lag of every spring part over an action, degrees per frame, zero at both ends. */
function springs(
  doc: PuppetDoc,
  keys: PuppetKeysT,
  action: ActionRange,
  poses: Map<number, Pose>,
): Map<string, number[]> {
  const [a, b] = action.frames
  const out = new Map<string, number[]>()
  keys.springs.forEach((s, i) => {
    try {
      partName(doc, s.part)
    } catch (e) {
      throw new PuppetError(`springs[${i}]: ${(e as Error).message}`)
    }
    const rot: number[] = []
    let r = 0
    let v = 0
    let prevX: number | null = null
    for (let f = a; f <= b; f++) {
      const w = worldPivot(doc, poses.get(f)!, s.part)
      const vx = prevX === null ? 0 : w.x - prevX
      prevX = w.x
      const target = -s.gain * vx
      v += (target - r) * s.stiffness
      v *= s.damping
      r += v
      const env = Math.max(0, Math.min(1, (f - a) / s.settle, (b - f) / s.settle))
      rot.push(r * env)
    }
    out.set(s.part, rot)
  })
  return out
}

// ---- follow-through: the joints chase their keys through a spring (follow.ts)

function followThrough(
  doc: PuppetDoc,
  keys: PuppetKeysT,
  action: ActionRange,
  entry: PuppetKeysT['actions'][string],
  tracks: Tracks,
  poses: Map<number, Pose>,
): void {
  const [a, b] = action.frames
  const n = b - a + 1
  // a limb's parts are placed by its solver, and a held part keeps to its keys
  const fixed = new Set<string>(entry.hold)
  entry.hold.forEach((h, i) => {
    try {
      partName(doc, h)
    } catch (e) {
      throw new PuppetError(`actions.${action.name}.hold[${i}]: ${(e as Error).message}`)
    }
  })
  for (const t of entry.targets) {
    const def = keys.limbs[t.limb]
    if (def) for (const p of [def.upper, def.lower, def.end, def.cap]) if (p) fixed.add(p)
  }
  const loop: [number, number] | undefined =
    action.loop && action.loop[0] >= a && action.loop[1] <= b
      ? [action.loop[0] - a, action.loop[1] - a]
      : undefined
  for (const [part, weight] of Object.entries(keys.follow.weights)) {
    try {
      partName(doc, part)
    } catch (e) {
      throw new PuppetError(`follow.weights: ${(e as Error).message}`)
    }
    if (fixed.has(part) || !tracks.get(part)?.has('rotate')) continue
    const target: number[] = []
    for (let f = a; f <= b; f++) target.push(poses.get(f)!.parts.get(part)!.rotate)
    // while the part, or a part it carries, is in contact (a planted foot pins the leg above it,
    // a resting hand the arm) it holds to its keys
    const free = new Array<number>(n).fill(1)
    for (const c of entry.contacts) {
      let carried = false
      for (let q = doc.parts.get(c.part); q; q = q.parent ? doc.parts.get(q.parent) : undefined) {
        if (q.name === part) carried = true
      }
      if (!carried) continue
      for (let f = a; f <= b; f++) {
        const outside = f < c.from ? c.from - f : f > c.to ? f - c.to : 0
        free[f - a] = Math.min(free[f - a]!, Math.min(1, outside / 4))
      }
    }
    const turned = follow(target, springFor(weight), {
      ...(loop ? { loop } : {}),
      settle: keys.follow.settle,
      free,
      strength: keys.follow.strength,
    })
    for (let f = a; f <= b; f++) poses.get(f)!.parts.get(part)!.rotate = turned[f - a]!
  }
}

// ---- limbs: a placed end, a solved joint (limbs.ts)

/** A motion rule an action breaks (spec 9.1 "Motion rules"): reported, never fixed by the tool. */
export interface MotionIssue {
  action: string
  frame: number
  part: string
  rule: 'reach' | 'contact' | 'limit' | 'balance'
  message: string
}

const TARGET_CHANNELS = ['side', 'lift', 'turn'] as const

function limbGeometry(
  doc: PuppetDoc,
  keys: PuppetKeysT,
  name: string,
): LimbGeometry & { group: string } {
  const def = keys.limbs[name]
  if (!def) {
    const near = nearest(name, Object.keys(keys.limbs), {})?.value
    throw new PuppetError(`no limb "${name}"${near ? `; nearest is "${near}"` : ''}`)
  }
  const where = `limbs.${name}`
  const part = (field: 'upper' | 'lower' | 'end' | 'cap') => {
    try {
      return partName(doc, def[field]!)
    } catch (e) {
      throw new PuppetError(`${where}.${field}: ${(e as Error).message}`)
    }
  }
  const upper = part('upper')
  const lower = part('lower')
  const end = part('end')
  if (!upper.parent || lower.parent !== upper.parent) {
    throw new PuppetError(
      `${where}: ${def.upper} and ${def.lower} must sit side by side in one part`,
    )
  }
  if (end.parent !== lower.name)
    throw new PuppetError(`${where}: ${def.end} must be inside ${def.lower}`)
  if (def.cap && part('cap').parent !== lower.name) {
    throw new PuppetError(`${where}: ${def.cap} must be inside ${def.lower}`)
  }
  return {
    group: upper.parent,
    hip: upper.pivot,
    knee: lower.pivot,
    end: end.pivot,
    hipRadius: def.hipRadius,
    kneeRadius: def.kneeRadius,
    fill: def.fill,
    shade: def.shade,
  }
}

function solveLimbs(
  doc: PuppetDoc,
  keys: PuppetKeysT,
  action: ActionRange,
  targets: PuppetKeysT['actions'][string]['targets'],
  poses: Map<number, Pose>,
): MotionIssue[] {
  const [a, b] = action.frames
  const byLimb = new Map<string, Map<(typeof TARGET_CHANNELS)[number], TrackKey[]>>()
  targets.forEach((t, i) => {
    const where = `actions.${action.name}.targets[${i}]`
    if (t.at < a || t.at > b) {
      throw new PuppetError(`${where}: at ${t.at} is outside frames ${a}..${b} of ${action.name}`)
    }
    let tracks = byLimb.get(t.limb)
    if (!tracks) byLimb.set(t.limb, (tracks = new Map()))
    let any = false
    for (const ch of TARGET_CHANNELS) {
      const v = t[ch]
      if (v === undefined) continue
      any = true
      let tr = tracks.get(ch)
      if (!tr) tracks.set(ch, (tr = []))
      if (tr.some((x) => x.at === t.at)) {
        throw new PuppetError(`${where}: ${t.limb}.${ch} is set twice at frame ${t.at}`)
      }
      if ((t.at === a || t.at === b) && v !== 0) {
        throw new PuppetError(
          `${where}: ${t.limb}.${ch} at frame ${t.at} is ${v}; the ${t.at === a ? 'first' : 'last'} frame must be the home pose (0)`,
        )
      }
      tr.push({ at: t.at, value: v, ease: t.ease ?? 'in-out' })
    }
    if (!any) throw new PuppetError(`${where}: a target needs at least one of side, lift, turn`)
  })
  const issues: MotionIssue[] = []
  for (const [name, tracks] of byLimb) {
    let g: ReturnType<typeof limbGeometry>
    try {
      g = limbGeometry(doc, keys, name)
    } catch (e) {
      throw new PuppetError(`actions.${action.name}.targets: ${(e as Error).message}`)
    }
    const def = keys.limbs[name]!
    for (const tr of tracks.values()) {
      for (const end of [a, b])
        if (!tr.some((x) => x.at === end)) tr.push({ at: end, value: 0, ease: 'in-out' })
      tr.sort((x, y) => x.at - y.at)
    }
    let worst = { frame: a, beyond: 0 }
    for (let f = a; f <= b; f++) {
      const pose = poses.get(f)!
      if (pose.parts.has(def.lower)) {
        throw new PuppetError(
          `actions.${action.name}: ${def.lower} has keys of its own, but the limb "${name}" places it; key the limb's targets instead`,
        )
      }
      const gp = pose.parts.get(g.group) ?? HOME
      if (gp.rotate !== 0 || gp.scaleX !== 1 || gp.scaleY !== 1) {
        throw new PuppetError(
          `actions.${action.name}: ${g.group} is turned or scaled at frame ${f}; the part holding the limb "${name}" may only move`,
        )
      }
      const at = (ch: (typeof TARGET_CHANNELS)[number]) => {
        const tr = tracks.get(ch)
        return tr ? valueAt(tr, f) : 0
      }
      const sol = solveLimb(
        g,
        { x: gp.x, y: gp.y },
        { side: at('side'), lift: at('lift'), turn: at('turn') },
      )
      if (sol.beyond > worst.beyond) worst = { frame: f, beyond: sol.beyond }
      if (sol.rest) continue
      pose.parts.set(def.lower, { ...HOME, ...sol.lower })
      const e = pose.parts.get(def.end) ?? { ...HOME }
      pose.parts.set(def.end, { ...e, rotate: e.rotate + sol.endRotate })
      if (!pose.drawn) pose.drawn = new Map()
      pose.drawn.set(def.upper, sol.upperDrawn)
      if (def.cap) pose.drawn.set(def.cap, sol.capDrawn)
    }
    if (worst.beyond > 0.5) {
      issues.push({
        action: action.name,
        frame: worst.frame,
        part: def.end,
        rule: 'reach',
        message: `${name}: ${def.end} is ${worst.beyond.toFixed(1)} px beyond the limb's reach at frame ${worst.frame}`,
      })
    }
  }
  return issues
}

function checkContacts(
  doc: PuppetDoc,
  action: ActionRange,
  contacts: PuppetKeysT['actions'][string]['contacts'],
  poses: Map<number, Pose>,
): MotionIssue[] {
  const [a, b] = action.frames
  const issues: MotionIssue[] = []
  contacts.forEach((c, i) => {
    const where = `actions.${action.name}.contacts[${i}]`
    try {
      partName(doc, c.part)
    } catch (e) {
      throw new PuppetError(`${where}: ${(e as Error).message}`)
    }
    if (c.from < a || c.to > b || c.from > c.to) {
      throw new PuppetError(
        `${where}: ${c.from}..${c.to} must lie inside frames ${a}..${b} of ${action.name}`,
      )
    }
    const home = worldPivot(doc, poses.get(c.from)!, c.part)
    let worst = { frame: c.from, d: 0 }
    for (let f = c.from + 1; f <= c.to; f++) {
      const w = worldPivot(doc, poses.get(f)!, c.part)
      const d = Math.hypot(w.x - home.x, w.y - home.y)
      if (d > worst.d) worst = { frame: f, d }
    }
    if (worst.d > c.tolerance) {
      issues.push({
        action: action.name,
        frame: worst.frame,
        part: c.part,
        rule: 'contact',
        message: `${c.part} is held from ${c.from} to ${c.to} but slides ${worst.d.toFixed(1)} px by frame ${worst.frame}`,
      })
    }
  })
  return issues
}

function checkLimits(
  doc: PuppetDoc,
  keys: PuppetKeysT,
  action: ActionRange,
  poses: Map<number, Pose>,
): MotionIssue[] {
  const [a, b] = action.frames
  const issues: MotionIssue[] = []
  for (const [part, lim] of Object.entries(keys.limits)) {
    try {
      partName(doc, part)
    } catch (e) {
      throw new PuppetError(`limits: ${(e as Error).message}`)
    }
    const [lo, hi] = lim.rotate
    let worst = { frame: a, over: 0, turn: 0 }
    for (let f = a; f <= b; f++) {
      const r = poses.get(f)!.parts.get(part)?.rotate ?? 0
      const over = Math.max(lo - r, r - hi, 0)
      if (over > worst.over) worst = { frame: f, over, turn: r }
    }
    if (worst.over > 0.05) {
      issues.push({
        action: action.name,
        frame: worst.frame,
        part,
        rule: 'limit',
        message: `${part} turns ${worst.turn.toFixed(1)} degrees at frame ${worst.frame}, ${worst.over.toFixed(1)} past its limit of ${lo}..${hi}`,
      })
    }
  }
  return issues
}

function checkBalance(
  doc: PuppetDoc,
  keys: PuppetKeysT,
  action: ActionRange,
  entry: PuppetKeysT['actions'][string],
  poses: Map<number, Pose>,
): MotionIssue[] {
  const bal = keys.balance
  if (!bal || bal.masses.length === 0) return []
  for (const m of bal.masses) {
    try {
      partName(doc, m.part)
    } catch (e) {
      throw new PuppetError(`balance.masses: ${(e as Error).message}`)
    }
  }
  for (const f of bal.feet) {
    try {
      partName(doc, f)
    } catch (e) {
      throw new PuppetError(`balance.feet: ${(e as Error).message}`)
    }
  }
  const total = bal.masses.reduce((n, m) => n + m.weight, 0)
  const [a, b] = action.frames
  let worst = { frame: a, out: 0 }
  for (let f = a; f <= b; f++) {
    const pose = poses.get(f)!
    let lo = Infinity
    let hi = -Infinity
    for (const foot of bal.feet) {
      const w = worldPivot(doc, pose, foot)
      if (Math.abs(w.y - doc.parts.get(foot)!.pivot.y) > bal.floor) continue
      lo = Math.min(lo, w.x - bal.halfWidth)
      hi = Math.max(hi, w.x + bal.halfWidth)
    }
    if (entry.seat && f >= entry.seat.from && f <= entry.seat.to) {
      lo = Math.min(lo, entry.seat.x[0])
      hi = Math.max(hi, entry.seat.x[1])
    }
    if (lo > hi) continue // in the air: nothing bears her weight, so there is nothing to tip over
    let cx = 0
    for (const m of bal.masses) {
      cx += (worldPoint(doc, pose, m.part, { x: m.at[0], y: m.at[1] }).x * m.weight) / total
    }
    const out = Math.max(lo - bal.margin - cx, cx - hi - bal.margin, 0)
    if (out > worst.out) worst = { frame: f, out }
  }
  if (worst.out <= 0.5) return []
  return [
    {
      action: action.name,
      frame: worst.frame,
      part: 'root',
      rule: 'balance',
      message: `her weight is ${worst.out.toFixed(0)} px outside what holds her up at frame ${worst.frame}`,
    },
  ]
}

/** Every frame's pose for one action, keyed by Blender frame; the ends are the home pose. */
export function posesForAction(
  doc: PuppetDoc,
  keys: PuppetKeysT,
  action: ActionRange,
): Map<number, Pose> {
  return solveAction(doc, keys, action).poses
}

/** The same poses with the mouth moving or still; nothing else changes (D18). */
export function speechPoses(
  doc: PuppetDoc,
  keys: PuppetKeysT,
  poses: Map<number, Pose>,
  mouth: 'moving' | 'still',
): Map<number, Pose> {
  const speech = keys.speech
  if (!speech) {
    throw new PuppetError(
      'actions.puppet.yaml has no speech entry (the mouth part, its still shape and its moving shapes)',
    )
  }
  try {
    for (const s of [speech.still, ...speech.moving.map(([name]) => name)])
      shapeName(doc, speech.part, s)
  } catch (e) {
    throw new PuppetError(`speech: ${(e as Error).message}`)
  }
  const cycle = speech.moving.flatMap(([name, frames]) => Array<string>(frames).fill(name))
  return new Map(
    [...poses].map(([frame, pose], i) => {
      const shape = mouth === 'still' ? speech.still : cycle[i % cycle.length]!
      return [frame, { ...pose, shapes: new Map(pose.shapes).set(speech.part, shape) }]
    }),
  )
}

/** The motion rules an action breaks: a foot out of reach, a held part that slides. */
export function issuesForAction(
  doc: PuppetDoc,
  keys: PuppetKeysT,
  action: ActionRange,
): MotionIssue[] {
  return solveAction(doc, keys, action).issues
}

function solveAction(
  doc: PuppetDoc,
  keys: PuppetKeysT,
  action: ActionRange,
): { poses: Map<number, Pose>; issues: MotionIssue[] } {
  const entry = keys.actions[action.name]
  if (!entry) {
    const near = nearest(action.name, Object.keys(keys.actions), {})?.value
    throw new PuppetError(
      `actions.puppet.yaml: no entry for action "${action.name}"${near ? `; nearest is "${near}"` : ''}`,
    )
  }
  const [a, b] = action.frames
  const tracks = buildTracks(doc, action, entry.keys)
  const shapes = buildShapes(doc, action, entry.shapes)
  const poses = new Map<number, Pose>()
  for (let f = a; f <= b; f++) {
    const parts = new Map<string, PartPose>()
    for (const [part, byChannel] of tracks) {
      const p: PartPose = { ...HOME }
      for (const [ch, t] of byChannel) p[ch] = valueAt(t, f)
      parts.set(part, p)
    }
    const shown = new Map<string, string>()
    for (const t of shapes) shown.set(t.part, shapeAt(doc, t, f, b))
    poses.set(f, { parts, shapes: shown })
  }
  if (entry.follow ?? keys.follow.default) followThrough(doc, keys, action, entry, tracks, poses)
  const issues = entry.targets.length > 0 ? solveLimbs(doc, keys, action, entry.targets, poses) : []
  if (keys.springs.length > 0) {
    const lag = springs(doc, keys, action, poses)
    for (const [part, rot] of lag) {
      for (let f = a; f <= b; f++) {
        const pose = poses.get(f)!
        const p = pose.parts.get(part) ?? { ...HOME }
        pose.parts.set(part, { ...p, rotate: p.rotate + rot[f - a]! })
      }
    }
  }
  issues.push(...checkContacts(doc, action, entry.contacts, poses))
  issues.push(...checkLimits(doc, keys, action, poses))
  issues.push(...checkBalance(doc, keys, action, entry, poses))
  return { poses, issues }
}
