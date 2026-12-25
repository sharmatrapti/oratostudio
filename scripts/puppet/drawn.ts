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

export interface DrawnAction {
  /** Frame `i` of the action as an SVG; null is the puppet's home pose. */
  frame(i: number): string | null
  /** How far she has come at frame `i`, in source pixels. */
  travel(i: number): number
  track(i: number): Record<string, DrawnFoot>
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
export const DRAWN_LIMITS = { slide: 1, sink: 1, jerk: 18, travel: 0.5 }

/** Every motion rule the drawing breaks, as sentences with the frame in them. */
export function drawnIssues(
  drawn: DrawnAction,
  a: ActionRange,
  travel: CharacterActionT['travel'],
  fps: number,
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
      if (worst.v > DRAWN_LIMITS.jerk) {
        out.push(
          `the ${foot} ${joint === 'knee' ? 'knee' : 'foot'} jerks ${worst.v.toFixed(1)} degrees at frame ${no(worst.i)} (allowed ${DRAWN_LIMITS.jerk})`,
        )
      }
    }
  }
  return out
}
