import { z } from 'zod'
import { CharacterAction, speakingActions, walkIssues } from './character.js'
import { colorMessage, isColor } from './colors.js'
import { nearest, unknownWordMessage } from './nearest.js'
import { checkTimingGraph, DURATION_SYNTAX, parseTiming, TIMING_SYNTAX } from './timing.js'
import {
  ALIGNS,
  ANCHORS,
  ANIMATION_TYPES,
  ASPECTS,
  ASSET_KINDS,
  EASES,
  FITS,
  IN_OUT_PRESETS,
  LOOP_PRESETS,
  PALETTE_DEFAULTS,
  SHAPES,
  SIZE_WORDS,
  SLOT_NAMES,
  TEXT_ROLES,
  TRANSITIONS,
  ALIGN_SIDES,
} from './vocabulary.js'

// One zod schema is the single source of truth for scene.json (spec 07, section 3). Every enum
// is a vocabulary word with a corrective error: `slot "bottom" unknown; did you mean "lower-third"?`

function wordEnum<T extends readonly [string, ...string[]]>(values: T, field: string) {
  return z.enum(values, {
    errorMap: (issue, ctx) =>
      issue.code === 'invalid_enum_value'
        ? { message: unknownWordMessage(field, String(ctx.data), values) }
        : { message: ctx.defaultError },
  })
}

export const Id = z
  .string()
  .regex(/^[A-Za-z][\w-]*$/, 'id must start with a letter and contain only letters, digits, - or _')

export const Color = z.string().superRefine((v, ctx) => {
  if (!isColor(v)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: colorMessage('colour', v) })
})

export const Pct = z.string().regex(/^-?\d+(\.\d+)?%$/, 'a percentage like "12%" or "-3.5%"')
export const PxOrPct = z.union([z.number(), Pct])

export const Timing = z.union([z.number(), z.string()]).superRefine((v, ctx) => {
  if (!parseTiming(v)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `timing "${v}" not understood; use ${TIMING_SYNTAX}`,
    })
  }
})

export const Duration = z.union([z.number(), z.string()]).superRefine((v, ctx) => {
  if (!parseTiming(v, true)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `duration "${v}" not understood; use ${DURATION_SYNTAX}`,
    })
  }
})

export const Timeline = z.object({
  start: Timing,
  duration: Duration.optional(),
})

export const Placement = z
  .object({
    slot: wordEnum(SLOT_NAMES, 'slot').optional(),
    align: wordEnum(ALIGNS, 'align').optional(),
    fit: wordEnum(FITS, 'fit').optional(),
    nudge: z.object({ x: Pct.optional(), y: Pct.optional() }).optional(),
    scale: z.number().positive().optional(),
    /**
     * Line one side of this element up with the same side of another element, or of the
     * frame's 5% safe area (`to: 'frame'`). Persisted so a re-layout keeps the intent (5.1).
     */
    alignTo: z.object({ to: z.string().min(1), side: wordEnum(ALIGN_SIDES, 'side') }).optional(),
    /** Lay these elements under this one, top to bottom, inside the same slot. */
    stack: z.object({ with: z.array(Id).min(1), gap: Pct.default('2%') }).optional(),
    // Escape hatch (D5): pixel or percent coordinates.
    x: PxOrPct.optional(),
    y: PxOrPct.optional(),
    width: PxOrPct.optional(),
    height: PxOrPct.optional(),
    anchor: wordEnum(ANCHORS, 'anchor').optional(),
    angle: z.number().optional(),
  })
  .superRefine((p, ctx) => {
    if (p.slot === undefined && (p.x === undefined || p.y === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `placement needs a slot (${SLOT_NAMES.join(', ')}) or both x and y`,
      })
    }
  })

export const Animation = z
  .object({
    type: wordEnum(ANIMATION_TYPES, 'animation type'),
    preset: z.string(),
    duration: z.number().positive().optional(),
    ease: wordEnum(EASES, 'ease').optional(),
    delay: z.number().min(0).optional(),
    split: z.object({ by: z.enum(['word', 'letter']), stagger: z.number().min(0) }).optional(),
  })
  .superRefine((a, ctx) => {
    const options = a.type === 'loop' ? LOOP_PRESETS : IN_OUT_PRESETS
    if (!(options as readonly string[]).includes(a.preset)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['preset'],
        message: unknownWordMessage(`${a.type} preset`, a.preset, options),
      })
    }
  })

export const Transition = z.object({
  name: wordEnum(TRANSITIONS, 'transition'),
  duration: z.number().positive(),
})

const ElementBase = z.object({
  id: Id,
  timeline: Timeline,
  opacity: z.number().min(0).max(1).optional(),
  animations: z.array(Animation).optional(),
  /** Stage 7. */
  effects: z.array(z.record(z.unknown())).optional(),
})

const Drawn = ElementBase.extend({ placement: Placement })

export const TextElement = Drawn.extend({
  type: z.literal('text'),
  text: z.string().min(1, 'text must not be empty'),
  role: wordEnum(TEXT_ROLES, 'role').default('body'),
  size: z.union([wordEnum(SIZE_WORDS, 'size'), z.number().positive()]).optional(),
  font: z.string().optional(),
  weight: z.number().int().min(100).max(900).optional(),
  color: Color.optional(),
  alignText: wordEnum(ALIGNS, 'alignText').optional(),
  lineHeight: z.number().positive().optional(),
  maxLines: z.number().int().positive().optional(),
  background: z
    .object({
      color: Color,
      padding: z.number().min(0).default(0),
      radius: z.number().min(0).default(0),
    })
    .optional(),
})

export const ImageElement = Drawn.extend({
  type: z.literal('image'),
  asset: Id,
  fit: wordEnum(FITS, 'fit').optional(),
  radius: z.number().min(0).optional(),
  shadow: z.boolean().optional(),
})

export const ShapeElement = Drawn.extend({
  type: z.literal('shape'),
  shape: wordEnum(SHAPES, 'shape'),
  fill: Color,
  stroke: z.object({ color: Color, width: z.number().positive() }).optional(),
  radius: z.number().min(0).optional(),
})

export const VideoElement = Drawn.extend({
  type: z.literal('video'),
  asset: Id,
  trim: z.object({ start: z.number().min(0), end: z.number().positive() }).optional(),
  loop: z.boolean().optional(),
  volume: z.number().min(0).optional(),
  fit: wordEnum(FITS, 'fit').optional(),
})

export const AudioElement = ElementBase.extend({
  type: z.literal('audio'),
  asset: Id,
  trim: z.object({ start: z.number().min(0), end: z.number().positive() }).optional(),
  volume: z.number().min(0).optional(),
  fadeIn: z.number().min(0).optional(),
  fadeOut: z.number().min(0).optional(),
  speed: z.number().positive().optional(),
})

export const Character2dElement = Drawn.extend({
  type: z.literal('character2d'),
  asset: Id,
  actions: z
    .array(
      z.object({
        name: z.string(),
        duration: z.union([z.number().positive(), z.literal('auto')]).optional(),
        /** Play the action to its end (sit, then stand up) even when nothing different follows. */
        finish: z.boolean().optional(),
        /** A walking action comes in from this side of the frame to the element's place (WP 2.14). */
        from: z.enum(['left', 'right']).optional(),
        /** A walking action leaves the frame on this side. */
        to: z.enum(['left', 'right']).optional(),
      }),
    )
    .min(1),
  mirror: z.boolean().optional(),
  lipsync: Id.optional(),
  /** Colour for the character's tint zone; defaults to `brand`. Ignored when the asset has no tint mask. */
  tint: Color.optional(),
})

export const CaptionsElement = ElementBase.extend({
  type: z.literal('captions'),
  source: Id,
  style: z.string(),
  slot: wordEnum(SLOT_NAMES, 'slot').optional(),
  sentences: z.array(
    z.object({
      text: z.string(),
      start: z.number().min(0),
      end: z.number().min(0),
      words: z.array(z.object({ w: z.string(), s: z.number(), e: z.number() })),
      emoji: z.string().optional(),
    }),
  ),
})

export const Element = z.discriminatedUnion('type', [
  TextElement,
  ImageElement,
  ShapeElement,
  VideoElement,
  AudioElement,
  Character2dElement,
  CaptionsElement,
])

export const Asset = z.object({
  id: Id,
  kind: wordEnum(ASSET_KINDS, 'asset kind'),
  /** Relative to the project folder (`media/logo.png`) or `assets://...`. */
  src: z.string().min(1),
  meta: z
    .object({
      duration: z.number().positive().optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      hasAlpha: z.boolean().optional(),
      hasAudio: z.boolean().optional(),
      /** Character assets: `info.json` fields copied in at import (9.1). */
      fps: z.number().positive().optional(),
      actions: z.record(CharacterAction).optional(),
      /** Audio used for lipsync: the seconds in which a voice is heard (9.3), filled by the server. */
      speech: z.array(z.tuple([z.number().min(0), z.number().min(0)])).optional(),
      facing: z.enum(['left', 'right']).optional(),
      groundY: z.number().min(0).optional(),
      seatY: z.number().min(0).optional(),
      tint: z.object({ mask: z.string().min(1), default: Color }).optional(),
      /**
       * Character assets: every size of the video that exists (`high`, `mid`, `low`), each with
       * its tint mask beside it when the asset has a tint. The resolver picks the smallest that
       * is at least the drawn size (WP 2.5); `src` stays the largest.
       */
      variants: z
        .array(
          z.object({
            src: z.string().min(1),
            width: z.number().positive(),
            height: z.number().positive(),
          }),
        )
        .min(1)
        .optional(),
    })
    .default({}),
})

export const SceneSection = z.object({
  id: Id,
  name: z.string().optional(),
  duration: z.union([z.number().positive(), z.literal('auto')]),
  background: Color.optional(),
  transitionIn: Transition.optional(),
  elements: z.array(Element),
})

export const Palette = z.object({
  brand: Color.default(PALETTE_DEFAULTS.brand),
  accent: Color.default(PALETTE_DEFAULTS.accent),
  fg: Color.default(PALETTE_DEFAULTS.fg),
  bg: Color.default(PALETTE_DEFAULTS.bg),
  muted: Color.default(PALETTE_DEFAULTS.muted),
})

export const Settings = z
  .object({
    aspect: wordEnum(ASPECTS, 'aspect').default('16:9'),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    fps: z.number().int().positive().default(30),
    background: Color.default('bg'),
    transparent: z.boolean().default(false),
    palette: Palette.default({}),
    /** Stage 5. */
    style: z.string().optional(),
  })
  .superRefine((s, ctx) => {
    if (s.aspect === 'custom' && (s.width === undefined || s.height === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'aspect "custom" needs explicit width and height',
      })
    }
  })

export const SceneSchema = z
  .object({
    version: z.literal(1),
    settings: Settings.default({}),
    assets: z.array(Asset).default([]),
    scenes: z.array(SceneSection).min(1, 'a scene needs at least one section in scenes[]'),
    /** Project-wide audio on the global timeline (voice-over, music). */
    audio: z.array(AudioElement).default([]),
    /** Stage 3. */
    captions: CaptionsElement.optional(),
  })
  .superRefine((scene, ctx) => {
    const assetIds = scene.assets.map((a) => a.id)
    const assetSet = new Set(assetIds)
    const dup = (ids: string[], what: string, path: (string | number)[]) => {
      const seen = new Set<string>()
      ids.forEach((id, i) => {
        if (seen.has(id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [...path, i, 'id'],
            message: `duplicate ${what} id "${id}"`,
          })
        }
        seen.add(id)
      })
    }
    dup(assetIds, 'asset', ['assets'])
    dup(
      scene.scenes.map((s) => s.id),
      'scene',
      ['scenes'],
    )

    // Every element and project audio track shares one id space (timing refs cross them).
    const timed: Array<{
      id: string
      start: number | string
      duration?: number | string | undefined
      path: (string | number)[]
    }> = []
    scene.scenes.forEach((s, si) => {
      s.elements.forEach((el, ei) => {
        timed.push({
          id: el.id,
          start: el.timeline.start,
          duration: el.timeline.duration,
          path: ['scenes', si, 'elements', ei],
        })
      })
    })
    scene.audio.forEach((a, ai) => {
      timed.push({
        id: a.id,
        start: a.timeline.start,
        duration: a.timeline.duration,
        path: ['audio', ai],
      })
    })
    const seen = new Set<string>()
    for (const t of timed) {
      if (seen.has(t.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...t.path, 'id'],
          message: `duplicate element id "${t.id}"`,
        })
      }
      seen.add(t.id)
    }
    const ids = timed.map((t) => t.id)
    const pathOf = (id: string) => timed.find((t) => t.id === id)?.path ?? []

    // Asset references.
    const checkAsset = (ref: string, path: (string | number)[]) => {
      if (!assetSet.has(ref)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path,
          message: unknownWordMessage('asset', ref, assetIds),
        })
      }
    }
    scene.scenes.forEach((s, si) => {
      s.elements.forEach((el, ei) => {
        const p = ['scenes', si, 'elements', ei]
        if ('asset' in el) checkAsset(el.asset, [...p, 'asset'])
        if (el.type === 'character2d') {
          if (el.lipsync && !ids.includes(el.lipsync)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: [...p, 'lipsync'],
              message: unknownWordMessage('lipsync audio id', el.lipsync, ids),
            })
          }
          // Action names are checked against the asset's action map when the asset carries one.
          const actions = scene.assets.find((a) => a.id === el.asset)?.meta.actions
          if (actions) {
            const names = Object.keys(actions)
            el.actions.forEach((a, ai) => {
              if (!names.includes(a.name)) {
                ctx.addIssue({
                  code: z.ZodIssueCode.custom,
                  path: [...p, 'actions', ai, 'name'],
                  message: unknownWordMessage(`action of "${el.asset}"`, a.name, names),
                })
              }
            })
            for (const w of walkIssues(actions, el.actions)) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: [...p, 'actions', w.index, w.field],
                message: w.message,
              })
            }
            // While a character speaks it plays only actions packed with a speaking mouth (D18).
            if (el.lipsync) {
              const speaking = speakingActions(actions)
              const silent = el.actions.findIndex(
                (a) => actions[a.name] && !actions[a.name]!.speech,
              )
              if (silent >= 0 || el.actions.length === 0) {
                const name = el.actions[silent]?.name
                ctx.addIssue({
                  code: z.ZodIssueCode.custom,
                  path: name ? [...p, 'actions', silent, 'name'] : [...p, 'actions'],
                  message: speaking.length
                    ? `${name ? `"${el.asset}" cannot speak in "${name}"` : `"${el.asset}" needs an action it can speak in`}. With lipsync use: ${speaking.join(', ')}. Put a silent action in its own element without lipsync.`
                    : `"${el.asset}" has no action with a speaking mouth, so it cannot take lipsync`,
                })
              }
            }
          }
        }
        if (el.type !== 'audio' && el.type !== 'captions' && el.placement.stack) {
          const siblings = s.elements.map((e) => e.id)
          el.placement.stack.with.forEach((childId, ci) => {
            if (!siblings.includes(childId)) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: [...p, 'placement', 'stack', 'with', ci],
                message: unknownWordMessage(`stack child in scene "${s.id}"`, childId, siblings),
              })
            }
          })
        }
      })
    })
    scene.audio.forEach((a, ai) => checkAsset(a.asset, ['audio', ai, 'asset']))

    // Timing references and cycles, naming every id involved.
    const problems = checkTimingGraph(timed, (id) => nearest(id, ids, {})?.value ?? null)
    for (const pr of problems) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...pathOf(pr.itemId), 'timeline', pr.field],
        message: pr.message,
      })
    }
  })

export type Scene = z.infer<typeof SceneSchema>
export type SceneInput = z.input<typeof SceneSchema>
export type SceneSettings = Scene['settings']
export type SceneSectionT = Scene['scenes'][number]
export type ElementT = SceneSectionT['elements'][number]
export type DrawnElementT = Exclude<ElementT, { type: 'audio' } | { type: 'captions' }>
export type AudioElementT = z.infer<typeof AudioElement>
export type AssetT = z.infer<typeof Asset>
export type PlacementT = z.infer<typeof Placement>
export type AnimationT = z.infer<typeof Animation>

/** `scenes[0].elements[1].placement.slot: slot "bottom" unknown; did you mean "lower-third"?` */
export function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.reduce<string>((acc, seg) => {
      if (typeof seg === 'number') return `${acc}[${seg}]`
      return acc ? `${acc}.${seg}` : String(seg)
    }, '')
    let message = issue.message
    if (issue.code === 'invalid_type' && issue.received === 'undefined') {
      message = `required (expected ${issue.expected})`
    } else if (issue.code === 'invalid_union') {
      // Surface the most specific branch message instead of "Invalid input".
      const inner = issue.unionErrors.flatMap((e) => e.issues).find((i) => i.code === 'custom')
      if (inner) message = inner.message
    }
    return path ? `${path}: ${message}` : message
  })
}

export class SceneValidationError extends Error {
  constructor(public readonly errors: string[]) {
    super(`scene.json invalid:\n  ${errors.join('\n  ')}`)
    this.name = 'SceneValidationError'
  }
}

export type ParseResult = { ok: true; scene: Scene } | { ok: false; errors: string[] }

/** Validate and normalise (defaults applied) a scene document. */
export function parseScene(input: unknown): ParseResult {
  const r = SceneSchema.safeParse(input)
  if (r.success) return { ok: true, scene: r.data }
  return { ok: false, errors: formatIssues(r.error) }
}

/** Like parseScene but throws SceneValidationError. */
export function validateScene(input: unknown): Scene {
  const r = parseScene(input)
  if (!r.ok) throw new SceneValidationError(r.errors)
  return r.scene
}
