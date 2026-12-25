import { z } from 'zod'
import { colorMessage, isColor } from './colors.js'
import { unknownWordMessage } from './nearest.js'
import type { SpeechRange } from './speech.js'

// 2D characters (spec 07, section 9.1): the `info.json` next to a character's alpha video, and
// the sprite timeline that turns an element's action list into video seeks. One long VP9 video
// holds every action as a time range; a loop inside each range repeats to fill the time asked
// for. Nothing here reads files or touches a <video>: the loader validates JSON, the builder is
// a pure function, and WP 2.2 seeks with the segments it returns.

const Range = z.object({ start: z.number().min(0), end: z.number().min(0) })

/**
 * An action that walks (WP 2.14): how far she comes in source pixels over the intro, one loop and
 * the exit, and after how many seconds of the exit she stands. The intro speeds up to the loop's
 * even speed and the exit slows down from it, so a planted foot stays where it is.
 */
export const CharacterTravel = z
  .object({
    intro: z.number().min(0),
    loop: z.number().positive(),
    exit: z.number().min(0),
    stop: z.number().positive(),
  })
  .strict()

export const CharacterAction = z
  .object({
    start: z.number().min(0),
    end: z.number().positive(),
    /** Repeats to fill; defaults to the whole action. Frame `loop.end` is the next `loop.start`. */
    loop: Range.optional(),
    /** Source pixels to draw for this action; defaults to the whole frame. */
    crop: z
      .object({
        x: z.number().min(0),
        y: z.number().min(0),
        width: z.number().positive(),
        height: z.number().positive(),
      })
      .optional(),
    /**
     * The smallest rectangle that holds everything drawn in the action, in source pixels: what
     * the layout check measures, since most of a character's frame is empty (WP 2.13).
     */
    bounds: z
      .object({
        x: z.number().min(0),
        y: z.number().min(0),
        width: z.number().positive(),
        height: z.number().positive(),
      })
      .optional(),
    /** The action played when an element names none (one per character). */
    default: z.boolean().optional(),
    /**
     * The same action again for speaking (D18), the same body on every frame: where in the video
     * the version with the mouth moving and the one with it still start. One left out is the
     * action itself.
     */
    speech: z
      .object({ moving: z.number().min(0).optional(), still: z.number().min(0).optional() })
      .refine((s) => s.moving !== undefined || s.still !== undefined, {
        message: 'give moving, still or both',
      })
      .optional(),
    travel: CharacterTravel.optional(),
  })
  .superRefine((a, ctx) => {
    if (a.end <= a.start) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end'],
        message: `end ${a.end} must be after start ${a.start}`,
      })
    }
    if (a.loop) {
      if (a.loop.end <= a.loop.start) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['loop', 'end'],
          message: `loop end ${a.loop.end} must be after loop start ${a.loop.start}`,
        })
      } else if (a.loop.start < a.start || a.loop.end > a.end) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['loop'],
          message: `loop ${a.loop.start}..${a.loop.end} must lie inside the action ${a.start}..${a.end}`,
        })
      }
    }
  })

/**
 * `info.json` of a character folder. A vendor alpha export carries only `name`, `fps`, `size`
 * and `actions`; the rest is optional and describes a character made for Oratostudio (D8).
 */
export const CharacterInfo = z
  .object({
    name: z.string().min(1),
    fps: z.number().positive(),
    size: z.object({ width: z.number().positive(), height: z.number().positive() }),
    /** The side the character faces as rendered; the renderer mirrors for the other slot. */
    facing: z.enum(['left', 'right']).optional(),
    /** Ground line in source pixels, for bottom anchoring. Defaults to the frame bottom. */
    groundY: z.number().min(0).optional(),
    /** Where a prop lines up under `sit`, in source pixels. */
    seatY: z.number().min(0).optional(),
    /** A recolourable zone: `mask` is the file suffix (`high.mask.webm`), `default` the colour used without a brand. */
    tint: z
      .object({
        mask: z.string().min(1),
        default: z.string().superRefine((v, ctx) => {
          if (!isColor(v)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: colorMessage('colour', v) })
          }
        }),
      })
      .optional(),
    actions: z.record(CharacterAction).refine((a) => Object.keys(a).length > 0, {
      message: 'a character needs at least one action',
    }),
  })
  .superRefine((info, ctx) => {
    const defaults = Object.entries(info.actions)
      .filter(([, a]) => a.default)
      .map(([n]) => n)
    if (defaults.length > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['actions'],
        message: `only one action can be the default; found ${defaults.join(', ')}`,
      })
    }
    if (info.groundY !== undefined && info.groundY > info.size.height) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['groundY'],
        message: `groundY ${info.groundY} is below the frame (height ${info.size.height})`,
      })
    }
  })

export type CharacterActionT = z.infer<typeof CharacterAction>
export type CharacterInfoT = z.infer<typeof CharacterInfo>

export type CharacterInfoResult =
  { ok: true; info: CharacterInfoT } | { ok: false; errors: string[] }

/** Validate a parsed `info.json`; messages name the field (`actions.wave.loop: ...`). */
export function parseCharacterInfo(input: unknown): CharacterInfoResult {
  const r = CharacterInfo.safeParse(input)
  if (r.success) return { ok: true, info: r.data }
  return {
    ok: false,
    errors: r.error.issues.map((i) => {
      const path = i.path.map((p) => (typeof p === 'number' ? `[${p}]` : p)).join('.')
      return path ? `${path}: ${i.message}` : i.message
    }),
  }
}

/** The action an element plays when it names none: the one marked default, else the first. */
export function defaultAction(info: CharacterInfoT): string {
  const names = Object.keys(info.actions)
  return names.find((n) => info.actions[n]!.default) ?? names[0]!
}

/** The whole frame when an action has no crop. */
export function actionCrop(
  info: CharacterInfoT,
  name: string,
): NonNullable<CharacterActionT['crop']> {
  return (
    info.actions[name]?.crop ?? { x: 0, y: 0, width: info.size.width, height: info.size.height }
  )
}

export interface ActionSpec {
  name: string
  /** Seconds, or 'auto' (one pass). Omitted means 'auto'. */
  duration?: number | 'auto' | undefined
  /** Play the exit even when nothing different follows. */
  finish?: boolean | undefined
  /** A walking action (`travel`): walks in from outside this side of the frame to her place. */
  from?: 'left' | 'right' | undefined
  /** A walking action: walks from her place out of this side of the frame. */
  to?: 'left' | 'right' | undefined
}

/** The names of the actions that walk (WP 2.14). */
export function walkingActions(actions: Record<string, CharacterActionT>): string[] {
  return Object.keys(actions).filter((n) => actions[n]!.travel)
}

/** What is wrong with the walks in an action list, each with the index it is at; empty when fine. */
export function walkIssues(
  actions: Record<string, CharacterActionT>,
  list: readonly ActionSpec[],
): { index: number; field: 'from' | 'to' | 'name' | 'duration'; message: string }[] {
  const out: ReturnType<typeof walkIssues> = []
  const walking = walkingActions(actions)
  list.forEach((a, index) => {
    const known = actions[a.name]
    if (!known) return
    if (!known.travel) {
      if (a.from || a.to) {
        out.push({
          index,
          field: a.from ? 'from' : 'to',
          message: `"${a.name}" stays in place. ${walking.length ? `Actions that cross the frame: ${walking.join(', ')}` : 'This character has no action that crosses the frame'}`,
        })
      }
      return
    }
    if (!a.from === !a.to) {
      out.push({
        index,
        field: 'name',
        message: `"${a.name}" needs one of from or to: from "left" or "right" walks in to her place, to "left" or "right" walks out`,
      })
    } else if (a.from && index > 0) {
      out.push({ index, field: 'from', message: `"${a.name}" with from must be the first action` })
    } else if (a.to && index < list.length - 1) {
      out.push({ index, field: 'to', message: `"${a.name}" with to must be the last action` })
    }
    if (typeof a.duration === 'number') {
      out.push({
        index,
        field: 'duration',
        message: `"${a.name}" takes as long as the distance needs; leave duration out`,
      })
    }
  })
  return out
}

export type SegmentKind = 'intro' | 'loop' | 'exit'

/** One straight run of the video: element-local `from..to` plays source `videoFrom` onward. */
export interface SpriteSegment {
  action: string
  kind: SegmentKind
  from: number
  to: number
  videoFrom: number
  /** Under lipsync: the same run with the mouth moving and with it still. */
  speech?: { moving: number; still: number }
  /** A walk (WP 2.14): where she is as this run starts, in signed source pixels from her place. */
  walk?: { at: number; dir: 1 | -1 }
}

/** Where one action of the list landed after snapping. */
export interface PlacedAction {
  name: string
  from: number
  to: number
  /** Whole loop passes played. */
  loops: number
  /** The element's end cut this action short (the list overran the element). */
  truncated: boolean
}

export interface SpriteTimeline {
  /** Seek runs in element-local time, contiguous from 0 to `duration`. */
  segments: SpriteSegment[]
  actions: PlacedAction[]
  /** The element's duration the timeline was built for. */
  duration: number
  fps: number
  /** Under lipsync: element-local seconds in which the voice is heard. */
  speech?: SpeechRange[]
  /** The walking action's numbers, when one plays. */
  walk?: { travel: NonNullable<CharacterActionT['travel']>; intro: number; loop: number }
}

export class CharacterError extends Error {
  constructor(
    message: string,
    public readonly path: (string | number)[] = [],
  ) {
    super(message)
    this.name = 'CharacterError'
  }
}

export interface WalkReach {
  /** From her place to just outside the left and right side of the frame, in source pixels. */
  left: number
  right: number
}

/**
 * Build the sprite timeline for an element (spec 9.1). Rules, all on the character's frame grid:
 *
 * - An action plays `start..loop.start` once (the intro), repeats `loop` to fill, then
 *   `loop.end..end` (the exit) only when the next action is a different one. The same action
 *   named twice in a row keeps looping with no intro or exit between.
 * - A numeric duration is a target: the number of loop passes is the nearest whole count, so
 *   every cut between actions lands on a loop boundary (no seam frame). The actual span is in
 *   `actions[i].from..to`.
 * - 'auto' (or no duration) is one pass: intro, one loop, exit if the next differs.
 * - The last action never exits; its loop fills to the element's end, cut wherever that falls.
 * - `finish` plays the exit whatever follows. On the last action the loop passes are as many as
 *   fit before it, and the time left after it is filled by the resting action: the default one,
 *   or while speaking the first one the character can speak in (D18). That action is added to
 *   `actions`, so the caller sees it.
 * - If the list overruns the element, the tail is cut and the cut action has `truncated`.
 * - An action with no `loop` loops over its whole range.
 * - A walk (`from`, `to`; WP 2.14) loops as often as `reach` (source pixels to be out of frame)
 *   asks for: the distance sets the steps. Walking in skips the intro and starts part way through
 *   a stride, just outside the frame, and always plays the exit; walking out ends when she is outside.
 */
export function buildSpriteTimeline(
  info: CharacterInfoT,
  actions: readonly ActionSpec[],
  duration: number,
  options: { path?: (string | number)[]; speech?: SpeechRange[]; reach?: WalkReach } = {},
): SpriteTimeline {
  const fps = info.fps
  const toF = (s: number) => Math.round(s * fps)
  const toS = (f: number) => Math.round((f / fps) * 1e6) / 1e6
  const names = Object.keys(info.actions)
  const list: ActionSpec[] = actions.length > 0 ? [...actions] : [{ name: defaultAction(info) }]
  const asked = list.length
  if (list[asked - 1]!.finish || list[asked - 1]!.from) {
    const rest = defaultAction(info)
    const speaking = options.speech ? speakingActions(info.actions) : []
    list.push({ name: !options.speech || speaking.includes(rest) ? rest : (speaking[0] ?? rest) })
  }
  const totalF = Math.max(0, toF(duration))

  const segments: SpriteSegment[] = []
  const placed: PlacedAction[] = []
  let cursor = 0 // element-local frames
  let walkInfo: SpriteTimeline['walk']

  const push = (
    action: string,
    kind: SegmentKind,
    fromF: number,
    lenF: number,
    videoF: number,
    walk?: SpriteSegment['walk'],
  ) => {
    if (lenF <= 0) return
    const { start, speech } = info.actions[action]!
    segments.push({
      action,
      kind,
      from: toS(fromF),
      to: toS(fromF + lenF),
      videoFrom: toS(videoF),
      ...(walk ? { walk } : {}),
      ...(options.speech && speech
        ? {
            speech: {
              moving: toS(toF(speech.moving ?? start) + videoF - toF(start)),
              still: toS(toF(speech.still ?? start) + videoF - toF(start)),
            },
          }
        : {}),
    })
  }

  for (let i = 0; i < list.length; i++) {
    const spec = list[i]!
    const a = info.actions[spec.name]
    if (!a) {
      throw new CharacterError(
        unknownWordMessage(`action for character "${info.name}"`, spec.name, names),
        [...(options.path ?? []), i, 'name'],
      )
    }
    const startF = toF(a.start)
    const endF = toF(a.end)
    const loopStartF = a.loop ? toF(a.loop.start) : startF
    const loopEndF = a.loop ? toF(a.loop.end) : endF
    const introF = loopStartF - startF
    const loopF = Math.max(1, loopEndF - loopStartF)
    const exitF = endF - loopEndF

    const prev = list[i - 1]
    const continues = prev !== undefined && prev.name === spec.name && !prev.finish
    const last = i === list.length - 1
    const walks = a.travel && (spec.from ?? spec.to) ? a.travel : undefined
    const exits =
      !spec.to &&
      (spec.finish === true || !!spec.from || (!last && list[i + 1]!.name !== spec.name))
    const intro = continues || (walks && spec.from) ? 0 : introF
    const exit = exits ? exitF : 0

    const remainingF = totalF - cursor
    let loops: number
    let skip = 0 // frames of the first loop walked too far outside the frame to be worth waiting for
    const side = spec.from ?? spec.to
    if (walks && side) {
      const need = (options.reach?.[side] ?? info.size.width) + walks.loop / loopF
      const fixed = spec.from ? walks.exit : walks.intro
      loops = Math.max(1, Math.ceil((need - fixed) / walks.loop))
      if (spec.from) {
        const spare = fixed + loops * walks.loop - need
        skip = Math.max(0, Math.min(loopF - 1, Math.floor((spare * loopF) / walks.loop)))
      }
      walkInfo = { travel: walks, intro: toS(introF), loop: toS(loopF) }
    } else if (last) {
      // Fill to the element's end; the end cut is not a seam, the element just stops.
      loops = Math.max(1, Math.ceil((remainingF - intro) / loopF))
    } else if (typeof spec.duration === 'number') {
      loops = Math.max(1, Math.round((toF(spec.duration) - intro - exit) / loopF))
    } else if (spec.finish && i === asked - 1) {
      loops = Math.max(1, Math.floor((remainingF - intro - exit) / loopF))
    } else {
      loops = 1
    }

    const from = cursor
    let wanted = intro + loops * loopF - skip + exit
    // The last action is meant to run out at the element's end; only an earlier one is cut short.
    const truncated = (!last || !!walks) && wanted > remainingF
    if (wanted > remainingF) wanted = remainingF
    const to = from + wanted

    // Emit the runs this action covers, each clipped at `to`.
    let f = from
    const dir = side && (side === 'left') === !!spec.from ? 1 : -1
    let at = walks && spec.from ? -dir * (loops * walks.loop + walks.exit) : 0
    const emit = (kind: SegmentKind, lenF: number, videoF: number) => {
      const len = Math.min(lenF, to - f)
      push(spec.name, kind, f, len, videoF, walks ? { at, dir } : undefined)
      if (walks && lenF > 0) at += (dir * walks[kind] * lenF) / (kind === 'loop' ? loopF : lenF)
      f += Math.max(0, len)
    }
    emit('intro', intro, startF)
    for (let k = 0; k < loops && f < to; k++) {
      const s = k === 0 ? skip : 0
      if (walks) at += (dir * walks.loop * s) / loopF
      emit('loop', loopF - s, loopStartF + s)
    }
    if (f < to) emit('exit', exit, loopEndF)

    placed.push({ name: spec.name, from: toS(from), to: toS(to), loops, truncated })
    cursor = to
    if (cursor >= totalF) break
  }

  return {
    segments,
    actions: placed,
    duration: toS(totalF),
    fps,
    ...(options.speech ? { speech: options.speech } : {}),
    ...(walkInfo ? { walk: walkInfo } : {}),
  }
}

export interface SpriteFrame {
  action: string
  kind: SegmentKind
  /** Source video time to seek, mid-frame on the character's grid. */
  videoTime: number
  /** Source frame index. */
  frame: number
  /** A walk: signed source pixels from her place, and the way she goes (1 is right). */
  walk?: { shift: number; dir: 1 | -1 }
}

/**
 * How far a walk has come `t` seconds into its intro, loop or exit, in source pixels. The intro
 * and the exit are the one cubic that has the right distance and the speed 0 and the loop's
 * speed at its ends. The drawing uses the same curve, so the ground and the feet agree.
 */
export function travelAt(
  walk: NonNullable<SpriteTimeline['walk']>,
  kind: SegmentKind,
  t: number,
): number {
  const { travel, intro, loop } = walk
  const speed = travel.loop / loop
  if (kind === 'loop') return speed * t
  const T = kind === 'intro' ? intro : travel.stop
  const u = Math.min(1, Math.max(0, t / T))
  const ease = travel[kind] * (3 * u * u - 2 * u ** 3)
  return kind === 'intro'
    ? ease + speed * T * (u ** 3 - u * u)
    : ease + speed * T * (u ** 3 - 2 * u * u + u)
}

/**
 * The video frame for element-local time `t`: the segment holding `t` (the last one for `t` at
 * or past the end), offset by `t - from`, snapped to the character's frame grid and landed
 * mid-frame so rounding never shows the neighbouring frame. At a loop wrap, `t = loop end`
 * maps to the loop's first frame again. Under lipsync the version whose mouth fits the voice at
 * the middle of the frame is chosen; both have the same body, so only the mouth changes.
 */
export function spriteFrameAt(timeline: SpriteTimeline, t: number): SpriteFrame | null {
  const segs = timeline.segments
  if (segs.length === 0) return null
  const tt = Math.max(0, t)
  let seg = segs[segs.length - 1]!
  for (const s of segs) {
    if (tt < s.to) {
      seg = s
      break
    }
  }
  const fps = timeline.fps
  // The frame showing at t is floor(t * fps); the epsilon absorbs float drift on exact frame times.
  const local = Math.max(0, Math.floor((tt - seg.from) * fps + 1e-6) / fps)
  const lastLocal = Math.max(0, Math.round((seg.to - seg.from) * fps) - 1) / fps
  const shown = Math.min(local, lastLocal)
  const middle = seg.from + shown + 0.5 / fps
  const heard = timeline.speech?.some(([a, b]) => middle >= a && middle < b) ?? false
  const from = seg.speech ? seg.speech[heard ? 'moving' : 'still'] : seg.videoFrom
  const frame = Math.round((from + shown) * fps)
  const at: SpriteFrame = {
    action: seg.action,
    kind: seg.kind,
    frame,
    videoTime: (frame + 0.5) / fps,
  }
  // On the character's own frame grid: the ground moves exactly when the feet do.
  if (seg.walk && timeline.walk) {
    const { at: start, dir } = seg.walk
    at.walk = { shift: start + dir * travelAt(timeline.walk, seg.kind, shown), dir }
  }
  return at
}

/** The actions a character can speak in: the ones packed with the mouth moving and still (D18). */
export function speakingActions(actions: Record<string, CharacterActionT>): string[] {
  return Object.keys(actions).filter((n) => actions[n]!.speech)
}

/** One size of a character's video. */
export interface CharacterFile {
  src: string
  width: number
  height: number
}

/**
 * The video to decode for a character drawn `drawnWidth` px wide: the smallest variant at
 * least that wide, else the largest there is (WP 2.5). Decode cost grows with the file's pixels,
 * and a file wider than the drawn size adds nothing the frame can show. Without variants the
 * asset's own `src` is the only choice.
 */
export function pickCharacterFile(
  asset: {
    src: string
    meta: {
      width?: number | undefined
      height?: number | undefined
      variants?: CharacterFile[] | undefined
    }
  },
  drawnWidth: number,
): CharacterFile {
  const variants = asset.meta.variants?.length
    ? [...asset.meta.variants].sort((a, b) => a.width - b.width)
    : [{ src: asset.src, width: asset.meta.width ?? 0, height: asset.meta.height ?? 0 }]
  const need = Math.ceil(drawnWidth - 0.5)
  return variants.find((v) => v.width >= need) ?? variants[variants.length - 1]!
}

/** Seconds of one pass of each action (intro, one loop, exit), the element's 'auto' duration. */
export function onePassDuration(info: CharacterInfoT, actions: readonly ActionSpec[]): number {
  const list = actions.length > 0 ? actions : [{ name: defaultAction(info) }]
  let total = 0
  for (const spec of list) {
    const a = info.actions[spec.name]
    if (!a) continue
    total += typeof spec.duration === 'number' ? spec.duration : a.end - a.start
  }
  return Math.round(total * 1e6) / 1e6
}
