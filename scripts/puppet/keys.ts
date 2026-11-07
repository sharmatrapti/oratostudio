// actions.puppet.yaml (spec 07, 9.1; WP 2.6): the keys that pose the puppet, per action, in the
// same Blender frames actions.yaml names. A key is {at, part, rotate, x, y, scale, ease}; a
// shape step is {at, part, shape}; a spring names a part that follows its own motion through
// the frame with a damped lag (the curls). Every action's first and last frame is the home
// pose: the poser keys it there itself and refuses a key that says otherwise.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import { nearest } from '@oratostudio/scene-schema'
import {
  HOME,
  partName,
  PuppetError,
  shapeName,
  worldPivot,
  type PartPose,
  type Pose,
  type PuppetDoc,
} from './puppet-svg.ts'

const Ease = z.enum(['linear', 'in', 'out', 'in-out'])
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

export const PuppetKeys = z
  .object({
    springs: z.array(Spring).default([]),
    actions: z.record(
      z.object({ keys: z.array(Key).default([]), shapes: z.array(Step).default([]) }).strict(),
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
      return t * t
    case 'out':
      return 1 - (1 - t) * (1 - t)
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

/** Every frame's pose for one action, keyed by Blender frame; the ends are the home pose. */
export function posesForAction(
  doc: PuppetDoc,
  keys: PuppetKeysT,
  action: ActionRange,
): Map<number, Pose> {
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
  return poses
}
