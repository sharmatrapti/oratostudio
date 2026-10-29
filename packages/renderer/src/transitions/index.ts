import {
  TransitionPresets,
  type ResolvedScene,
  type Transition2d,
  type TransitionPresetT,
} from '@oratostudio/scene-schema'
import table from '../../../assets/presets/transitions.json'
import type { GlParam } from './gl.js'

// The transition table (packages/assets/presets/transitions.json), inlined by Vite.
const PRESETS = new Map<string, TransitionPresetT>(
  TransitionPresets.parse(table).map((t) => [t.name, t]),
)

export function findTransition(name: string): TransitionPresetT {
  const t = PRESETS.get(name)
  if (!t) throw new Error(`unknown transition "${name}"`)
  return t
}

export function transitionNames(): string[] {
  return [...PRESETS.keys()]
}

/** How one scene boundary is drawn. */
export type TransitionPlan =
  | { name: string; sceneId: string; path: '2d'; kind: Transition2d }
  | { name: string; sceneId: string; path: 'gl'; glName: string; params: Record<string, GlParam> }

export interface WebglState {
  available: boolean
  software: boolean
  renderer: string
}

/**
 * `auto`: WebGL for every name with a gl-transitions entry when WebGL is hardware.
 * `prefer-2d`: the 2D equivalent wherever there is one (tests compare the two paths).
 */
export type TransitionPath = 'auto' | 'prefer-2d'

/**
 * Choose the drawing path for every `transitionIn` of the scene (spec 07, section 7):
 * 2D-only names (`cut`, `fade`) in 2D; the rest on WebGL when it is hardware; on software
 * WebGL (SwiftShader) the 2D equivalent when there is one, else WebGL anyway with a warning;
 * without WebGL the 2D equivalent, else a 2D crossfade with a warning.
 */
export function planTransitions(
  scene: ResolvedScene,
  webgl: WebglState,
  path: TransitionPath = 'auto',
): { plans: Map<string, TransitionPlan>; warnings: string[] } {
  const plans = new Map<string, TransitionPlan>()
  const warnings: string[] = []
  for (const sec of scene.scenes) {
    const tr = sec.transitionIn
    if (!tr || sec.index === 0 || tr.duration <= 0) continue
    const preset = findTransition(tr.name)
    const base = { name: tr.name, sceneId: sec.id }
    const gl = preset.gl
    const twoD = preset.twoD
    const useGl = gl !== null && webgl.available && !webgl.software && path === 'auto'
    if (useGl || (gl && !twoD && webgl.available)) {
      plans.set(sec.id, { ...base, path: 'gl', glName: gl!.name, params: gl!.params })
      if (!useGl && webgl.software) {
        warnings.push(
          `transition "${tr.name}" into scene ${sec.id} runs on software WebGL (${webgl.renderer}): slow, and frames may differ from the hardware path`,
        )
      }
    } else if (twoD) {
      plans.set(sec.id, { ...base, path: '2d', kind: twoD })
    } else {
      plans.set(sec.id, { ...base, path: '2d', kind: 'crossfade' })
      warnings.push(
        `transition "${tr.name}" into scene ${sec.id} needs WebGL, which is unavailable: drawn as a 2D crossfade`,
      )
    }
  }
  return { plans, warnings }
}

/** The scene boundary being crossed at global time t, with its progress, if any. */
export function transitionAt(
  scene: ResolvedScene,
  t: number,
): { fromIndex: number; toIndex: number; progress: number } | null {
  for (let i = 1; i < scene.scenes.length; i++) {
    const sec = scene.scenes[i]!
    const d = sec.transitionIn?.duration ?? 0
    if (d > 0 && t >= sec.start && t < sec.start + d) {
      return { fromIndex: i - 1, toIndex: i, progress: (t - sec.start) / d }
    }
  }
  return null
}
