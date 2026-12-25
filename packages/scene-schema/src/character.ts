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
 */
export function buildSpriteTimeline(
  info: CharacterInfoT,
  actions: readonly ActionSpec[],
  duration: number,
  options: { path?: (string | number)[]; speech?: SpeechRange[] } = {},
): SpriteTimeline {
  const fps = info.fps
  const toF = (s: number) => Math.round(s * fps)
  const toS = (f: number) => Math.round((f / fps) * 1e6) / 1e6
  const names = Object.keys(info.actions)
  const list: ActionSpec[] = actions.length > 0 ? [...actions] : [{ name: defaultAction(info) }]
  const asked = list.length
  if (list[asked - 1]!.finish) {
    const rest = defaultAction(info)
    const speaking = options.speech ? speakingActions(info.actions) : []
    list.push({ name: !options.speech || speaking.includes(rest) ? rest : (speaking[0] ?? rest) })
  }
  const totalF = Math.max(0, toF(duration))

  const segments: SpriteSegment[] = []
  const placed: PlacedAction[] = []
  let cursor = 0 // element-local frames

  const push = (action: string, kind: SegmentKind, fromF: number, lenF: number, videoF: number) => {
    if (lenF <= 0) return
    const { start, speech } = info.actions[action]!
    segments.push({
      action,
      kind,
      from: toS(fromF),
      to: toS(fromF + lenF),
      videoFrom: toS(videoF),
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
    const exits = spec.finish === true || (!last && list[i + 1]!.name !== spec.name)
    const intro = continues ? 0 : introF
    const exit = exits ? exitF : 0

    const remainingF = totalF - cursor
    let loops: number
    if (last) {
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
    let wanted = intro + loops * loopF + exit
    // The last action is meant to run out at the element's end; only an earlier one is cut short.
    const truncated = !last && wanted > remainingF
    if (wanted > remainingF) wanted = remainingF
    const to = from + wanted

    // Emit the runs this action covers, each clipped at `to`.
    let f = from
    const emit = (kind: SegmentKind, lenF: number, videoF: number) => {
      const len = Math.min(lenF, to - f)
      push(spec.name, kind, f, len, videoF)
      f += Math.max(0, len)
    }
    emit('intro', intro, startF)
    for (let k = 0; k < loops && f < to; k++) emit('loop', loopF, loopStartF)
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
  }
}

export interface SpriteFrame {
  action: string
  kind: SegmentKind
  /** Source video time to seek, mid-frame on the character's grid. */
  videoTime: number
  /** Source frame index. */
  frame: number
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
  return { action: seg.action, kind: seg.kind, frame, videoTime: (frame + 0.5) / fps }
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
