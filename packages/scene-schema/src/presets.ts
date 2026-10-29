// Animation presets (spec 07, section 3.3). The JSON files live in
// packages/assets/presets/animations/<type>-<name>.json and are validated by this schema both
// in the assets tests and when the render page loads them. One file per vocabulary name;
// the `-back`, `-bounce` and `-elastic` variants are an ease substitution, not a file.
import { z } from 'zod'
import { ANIMATION_TYPES, TRANSITIONS, type AnimationType } from './vocabulary.js'

/** The scene-boundary effects the page draws in 2D, without WebGL (spec 07, section 7). */
export const TRANSITION_2D = [
  'cut',
  'fade',
  'crossfade',
  'wipe-left',
  'wipe-right',
  'wipe-up',
  'wipe-down',
] as const
export type Transition2d = (typeof TRANSITION_2D)[number]

/**
 * One row of packages/assets/presets/transitions.json: a vocabulary name, the gl-transitions
 * entry that draws it on WebGL (null: 2D only), and its 2D equivalent (null: WebGL only).
 */
export const TransitionPreset = z
  .object({
    name: z.enum(TRANSITIONS),
    description: z.string().min(1),
    /** Seconds; the suggested duration shown in `presets://transitions`. */
    duration: z.number().positive(),
    gl: z
      .object({
        name: z.string().min(1),
        params: z.record(z.union([z.number(), z.array(z.number())])).default({}),
      })
      .nullable(),
    twoD: z.enum(TRANSITION_2D).nullable(),
  })
  .refine((t) => t.gl !== null || t.twoD !== null, 'a transition needs gl, twoD or both')
export const TransitionPresets = z.array(TransitionPreset)
export type TransitionPresetT = z.infer<typeof TransitionPreset>

/**
 * The animatable channels. `x` and `y` are fractions of the frame width and height, `scale`
 * a multiplier about the element's centre, `rotate` degrees about the centre, `blur` pixels
 * at 1080p (scaled with the frame), `opacity` 0..1 multiplied with the element's own.
 */
export const PRESET_PROPERTIES = ['opacity', 'x', 'y', 'scale', 'rotate', 'blur'] as const
export type PresetProperty = (typeof PRESET_PROPERTIES)[number]

/** The value of every channel when nothing animates it. */
export const REST: Readonly<Record<PresetProperty, number>> = {
  opacity: 1,
  x: 0,
  y: 0,
  scale: 1,
  rotate: 0,
  blur: 0,
}

const PARAM_REF = /^(-?)\$([a-z][a-zA-Z0-9]*)$/

/** A number, or `$name` / `-$name` for a value from the preset's `params`. */
export const KeyframeValue = z.union([
  z.number(),
  z.string().regex(PARAM_REF, 'a number or $param'),
])

export const Keyframe = z.object({
  /** 0..1 of the animation's duration. */
  time: z.number().min(0).max(1),
  value: KeyframeValue,
  /** GSAP ease for the segment that ends at this keyframe; default the animation's ease. */
  ease: z.string().optional(),
})

export const PresetPropertyTrack = z
  .object({
    name: z.enum(PRESET_PROPERTIES),
    keyframes: z.array(Keyframe).min(2),
  })
  .superRefine((p, ctx) => {
    const k = p.keyframes
    if (k[0]!.time !== 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'first keyframe must be at time 0' })
    }
    if (k[k.length - 1]!.time !== 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'last keyframe must be at time 1' })
    }
    for (let i = 1; i < k.length; i++) {
      if (k[i]!.time <= k[i - 1]!.time) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'keyframe times must increase' })
      }
    }
  })

export const Preset = z.object({
  name: z.string().min(1),
  type: z.enum(ANIMATION_TYPES),
  description: z.string().min(1),
  /** Seconds; the default when the animation gives none. Loops: one period. */
  duration: z.number().positive(),
  /** GSAP ease name used by every segment without its own. */
  ease: z.string().min(1),
  /** Defaults for `$param` references. */
  params: z.record(z.number()).default({}),
  properties: z.array(PresetPropertyTrack).min(1),
})
export type PresetT = z.infer<typeof Preset>
export type KeyframeT = z.infer<typeof Keyframe>

/** The file stem of a preset: `in-fade`, `out-slide-left`, `loop-pulse`. */
export function presetKey(type: AnimationType, name: string): string {
  return `${type}-${name}`
}

export const PRESET_VARIANTS = ['back', 'bounce', 'elastic'] as const
export type PresetVariant = (typeof PRESET_VARIANTS)[number]

/** `slide-left-bounce` -> `{ base: 'slide-left', variant: 'bounce' }`; loops have no variant. */
export function splitPresetName(name: string): { base: string; variant: PresetVariant | null } {
  for (const v of PRESET_VARIANTS) {
    if (name.endsWith(`-${v}`)) return { base: name.slice(0, -v.length - 1), variant: v }
  }
  return { base: name, variant: null }
}

/** The ease a variant stands for: overshoot on the way in, anticipation on the way out. */
export function variantEase(variant: PresetVariant, type: AnimationType): string {
  const dir = type === 'out' ? 'in' : 'out'
  switch (variant) {
    case 'back':
      return `back.${dir}(1.7)`
    case 'bounce':
      return `bounce.${dir}`
    case 'elastic':
      return `elastic.${dir}(1, 0.5)`
  }
}

/** A keyframe value with `$param` references substituted from the preset's params. */
export function keyframeValue(value: number | string, params: Record<string, number>): number {
  if (typeof value === 'number') return value
  const m = PARAM_REF.exec(value)
  if (!m) throw new Error(`bad keyframe value "${value}"`)
  const v = params[m[2]!]
  if (v === undefined) throw new Error(`preset param "$${m[2]}" has no value`)
  return m[1] === '-' ? -v : v
}
