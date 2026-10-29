import type { FabricObject } from 'fabric'
import { gsap } from 'gsap'
import {
  keyframeValue,
  REST,
  splitPresetName,
  variantEase,
  type AnimationT,
  type PresetProperty,
  type PresetT,
  type ResolvedElement,
} from '@oratostudio/scene-schema'
import { findPreset } from './presets.js'

/**
 * Animation presets compiled to GSAP (spec 07, section 3.3). Every animation of an element
 * owns one state object per drawn object (one per text fragment when the text is split) and
 * tweens only that; the states compose at apply time, so an `in` slide, a `loop` pulse and an
 * `out` fade on the same element never fight over a property. Nothing here reads a clock:
 * the nested timelines live on the scene graph's paused master timeline and `seek(t)` places
 * them, after which `apply()` writes the composed state to the Fabric objects.
 */
export type AnimState = Record<PresetProperty, number>

/** The object as created by its element: the pose every animation is relative to. */
export interface RestTransform {
  left: number
  top: number
  scaleX: number
  scaleY: number
  angle: number
  opacity: number
  width: number
  height: number
}

export interface Placement {
  left: number
  top: number
  scaleX: number
  scaleY: number
  angle: number
  opacity: number
  /** Pixels at the frame size. */
  blur: number
}

/** Composition rule: opacity and scale multiply, x, y, rotate and blur add. */
export function composeStates(states: readonly AnimState[]): AnimState {
  const out: AnimState = { ...REST }
  for (const s of states) {
    out.opacity *= s.opacity
    out.scale *= s.scale
    out.x += s.x
    out.y += s.y
    out.rotate += s.rotate
    out.blur += s.blur
  }
  return out
}

/**
 * Where an object goes for a composed state: `x` and `y` move it by fractions of the frame,
 * `scale` and `rotate` act about its resting centre (the object keeps origin top-left, so the
 * corner is placed where the rotated, scaled box puts it), `blur` is in px at 1080p.
 */
export function placeState(
  rest: RestTransform,
  state: AnimState,
  frame: { width: number; height: number },
): Placement {
  const w = rest.width * rest.scaleX
  const h = rest.height * rest.scaleY
  const cx = rest.left + w / 2 + state.x * frame.width
  const cy = rest.top + h / 2 + state.y * frame.height
  const angle = rest.angle + state.rotate
  const rad = (angle * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const hw = (w * state.scale) / 2
  const hh = (h * state.scale) / 2
  return {
    left: cx - hw * cos + hh * sin,
    top: cy - hw * sin - hh * cos,
    scaleX: rest.scaleX * state.scale,
    scaleY: rest.scaleY * state.scale,
    angle,
    opacity: rest.opacity * state.opacity,
    blur: (state.blur * frame.height) / 1080,
  }
}

export interface Segment {
  property: PresetProperty
  from: number
  to: number
  /** Seconds from the animation's start. */
  at: number
  duration: number
  ease: string
}

export interface EaseChoice {
  /** The animation's own `ease`, when given. */
  animation?: string
  /** The ease of a `-back -bounce -elastic` suffix, when present. */
  variant?: string
}

/**
 * One animation's tween segments: consecutive keyframe pairs of every track, in seconds.
 * Ease precedence: keyframe > animation > variant suffix > preset. A variant never applies to
 * opacity (an overshooting fade clamps to full alpha and looks like no fade at all), so
 * `fade-back` fades like `fade` and `slide-left-back` overshoots only its motion.
 */
export function presetSegments(preset: PresetT, duration: number, ease: EaseChoice): Segment[] {
  const out: Segment[] = []
  for (const track of preset.properties) {
    const variant = track.name === 'opacity' ? undefined : ease.variant
    const fallback = ease.animation ?? variant ?? preset.ease
    const k = track.keyframes
    for (let i = 1; i < k.length; i++) {
      const a = k[i - 1]!
      const b = k[i]!
      out.push({
        property: track.name,
        from: keyframeValue(a.value, preset.params),
        to: keyframeValue(b.value, preset.params),
        at: a.time * duration,
        duration: (b.time - a.time) * duration,
        ease: b.ease ?? fallback,
      })
    }
  }
  return out
}

/** The state before an animation's first keyframe: every track at its keyframe 0. */
export function initialState(preset: PresetT): AnimState {
  const s: AnimState = { ...REST }
  for (const track of preset.properties) {
    s[track.name] = keyframeValue(track.keyframes[0]!.value, preset.params)
  }
  return s
}

export interface Schedule {
  /** Global seconds at which the animation (or its k-th fragment) starts. */
  at: number
  /** Extra plays after the first (loops only). */
  repeat: number
}

/**
 * Timing rules (spec 3.3): `in` starts at the element's start plus `delay`; `out` ends at the
 * element's end minus `delay`; `loop` starts with the element and repeats to its end. With a
 * split of n fragments, fragment k starts k x stagger later, and an `out` finishes the last
 * fragment at the element's end. Returns null when the animation falls entirely after the
 * element's end (nothing to draw).
 */
export function scheduleAnimation(
  a: Pick<AnimationT, 'type' | 'delay' | 'split'>,
  el: { start: number; end: number },
  duration: number,
  k: number,
  n: number,
): Schedule | null {
  const delay = a.delay ?? 0
  const stagger = n > 1 ? (a.split?.stagger ?? 0) : 0
  let at: number
  if (a.type === 'in') at = el.start + delay + k * stagger
  else if (a.type === 'out') at = el.end - delay - duration - (n - 1 - k) * stagger
  else at = el.start + k * stagger
  if (at >= el.end) return null
  const repeat = a.type === 'loop' ? Math.max(0, Math.ceil((el.end - at) / duration) - 1) : 0
  return { at, repeat }
}

export interface AnimTarget {
  object: FabricObject
  rest: RestTransform
  states: AnimState[]
  /** Current blur in frame pixels, read by the wrapped render. */
  blur: number
}

export interface ElementAnimator {
  targets: AnimTarget[]
  /** Write the composed state of every target to its Fabric object. Call after a seek. */
  apply(): void
}

export function restOf(o: FabricObject): RestTransform {
  return {
    left: o.left,
    top: o.top,
    scaleX: o.scaleX,
    scaleY: o.scaleY,
    angle: o.angle,
    opacity: o.opacity,
    width: o.width,
    height: o.height,
  }
}

/** Blur through the 2D context's filter around the object's own render (Chrome only; D15). */
function wrapBlur(target: AnimTarget): void {
  const orig = target.object.render.bind(target.object)
  target.object.render = (ctx: CanvasRenderingContext2D) => {
    if (target.blur > 0.05) {
      ctx.save()
      ctx.filter = `blur(${target.blur.toFixed(2)}px)`
      orig(ctx)
      ctx.restore()
    } else {
      orig(ctx)
    }
  }
}

/**
 * Compile an element's animations onto the master timeline. `objects` are its drawn objects
 * (the text fragments when split). Returns null when the element has no animations.
 */
export function compileElementAnimations(
  el: ResolvedElement,
  objects: FabricObject[],
  timeline: gsap.core.Timeline,
  frame: { width: number; height: number },
): ElementAnimator | null {
  const animations = el.source.animations ?? []
  if (animations.length === 0 || objects.length === 0) return null
  const targets: AnimTarget[] = objects.map((object) => ({
    object,
    rest: restOf(object),
    states: [],
    blur: 0,
  }))
  for (const t of targets) wrapBlur(t)

  for (const a of animations) {
    const preset = findPreset(a.type, a.preset)
    const { variant } = splitPresetName(a.preset)
    const duration = a.duration ?? preset.duration
    const segments = presetSegments(preset, duration, {
      ...(a.ease ? { animation: a.ease } : {}),
      ...(variant ? { variant: variantEase(variant, a.type) } : {}),
    })
    const n = targets.length
    targets.forEach((target, k) => {
      const state = initialState(preset)
      target.states.push(state)
      const sched = scheduleAnimation(a, el, duration, k, n)
      if (!sched) return
      const tl = gsap.timeline({ repeat: sched.repeat })
      for (const s of segments) {
        tl.fromTo(
          state,
          { [s.property]: s.from },
          {
            [s.property]: s.to,
            duration: s.duration,
            ease: s.ease,
            immediateRender: false,
            lazy: false,
          },
          s.at,
        )
      }
      timeline.add(tl, sched.at)
    })
  }

  return {
    targets,
    apply() {
      for (const t of targets) {
        const p = placeState(t.rest, composeStates(t.states), frame)
        t.object.set({
          left: p.left,
          top: p.top,
          scaleX: p.scaleX,
          scaleY: p.scaleY,
          angle: p.angle,
          opacity: p.opacity,
        })
        t.blur = p.blur
      }
    },
  }
}
