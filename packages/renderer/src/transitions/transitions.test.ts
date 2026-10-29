import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { TRANSITIONS, type ResolvedScene } from '@oratostudio/scene-schema'
import { describe, expect, it } from 'vitest'
import { wipeRect } from './fallback2d.js'
import { isSoftwareRenderer } from './gl.js'
import { findTransition, planTransitions, transitionAt, transitionNames } from './index.js'

const require = createRequire(import.meta.url)
const glNames = new Set(
  (
    JSON.parse(readFileSync(require.resolve('gl-transitions/gl-transitions.json'), 'utf8')) as {
      name: string
    }[]
  ).map((t) => t.name),
)

/** A resolved scene reduced to what the transition code reads. */
function scene(names: (string | null)[]): ResolvedScene {
  let start = 0
  const scenes = names.map((name, index) => {
    const d = 1
    if (index > 0 && name) start -= d
    const sec = {
      id: `s${index + 1}`,
      index,
      start,
      end: start + 3,
      duration: 3,
      background: null,
      transitionIn: index > 0 && name ? { name, duration: d } : null,
      elements: [],
    }
    start += 3
    return sec
  })
  return { scenes, duration: start } as unknown as ResolvedScene
}

const HW = { available: true, software: false, renderer: 'ANGLE (NVIDIA GeForce GTX 1650 Ti)' }
const SW = { available: true, software: true, renderer: 'ANGLE (Google, SwiftShader Device)' }
const NONE = { available: false, software: false, renderer: '' }

describe('transition table', () => {
  it('has exactly one row per vocabulary word', () => {
    expect(transitionNames().sort()).toEqual([...TRANSITIONS].sort())
  })
  it('every gl entry exists in the bundled gl-transitions collection', () => {
    for (const name of transitionNames()) {
      const gl = findTransition(name).gl
      if (gl) expect(glNames.has(gl.name), `${name} -> ${gl.name}`).toBe(true)
    }
  })
})

describe('planTransitions', () => {
  it('hardware WebGL: gl for every name with an entry, 2D for cut and fade, no warnings', () => {
    const { plans, warnings } = planTransitions(
      scene([null, 'crosszoom', 'fade', 'wipe-left', 'cut']),
      HW,
    )
    expect([...plans.values()].map((p) => [p.name, p.path])).toEqual([
      ['crosszoom', 'gl'],
      ['fade', '2d'],
      ['wipe-left', 'gl'],
      ['cut', '2d'],
    ])
    expect(warnings).toEqual([])
  })
  it('software WebGL: 2D equivalents where they exist, gl with a warning where not', () => {
    const { plans, warnings } = planTransitions(scene([null, 'crossfade', 'crosszoom']), SW)
    expect(plans.get('s2')).toMatchObject({ path: '2d', kind: 'crossfade' })
    expect(plans.get('s3')).toMatchObject({ path: 'gl', glName: 'CrossZoom' })
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/crosszoom.*software WebGL/)
  })
  it('no WebGL: a 2D crossfade with a warning for WebGL-only names', () => {
    const { plans, warnings } = planTransitions(scene([null, 'crosszoom', 'wipe-up']), NONE)
    expect(plans.get('s2')).toMatchObject({ path: '2d', kind: 'crossfade' })
    expect(plans.get('s3')).toMatchObject({ path: '2d', kind: 'wipe-up' })
    expect(warnings[0]).toMatch(/needs WebGL/)
  })
  it('prefer-2d draws wipes in 2D on hardware but keeps crosszoom on gl', () => {
    const { plans } = planTransitions(scene([null, 'wipe-down', 'crosszoom']), HW, 'prefer-2d')
    expect(plans.get('s2')).toMatchObject({ path: '2d', kind: 'wipe-down' })
    expect(plans.get('s3')).toMatchObject({ path: 'gl' })
  })
})

describe('transitionAt', () => {
  const s = scene([null, 'crossfade'])
  it('is null outside the window and gives progress inside it', () => {
    // s2 starts at 2 (3 - 1 s overlap); its window is [2, 3).
    expect(transitionAt(s, 1.99)).toBeNull()
    expect(transitionAt(s, 2)).toEqual({ fromIndex: 0, toIndex: 1, progress: 0 })
    expect(transitionAt(s, 2.25)!.progress).toBeCloseTo(0.25)
    expect(transitionAt(s, 3)).toBeNull()
  })
})

describe('wipeRect', () => {
  it('covers the incoming side by progress, in whole pixels', () => {
    expect(wipeRect('wipe-left', 0.25, 100, 50)).toEqual({ x: 75, y: 0, w: 25, h: 50 })
    expect(wipeRect('wipe-right', 0.25, 100, 50)).toEqual({ x: 0, y: 0, w: 25, h: 50 })
    expect(wipeRect('wipe-up', 0.5, 100, 50)).toEqual({ x: 0, y: 25, w: 100, h: 25 })
    expect(wipeRect('wipe-down', 0.5, 100, 50)).toEqual({ x: 0, y: 0, w: 100, h: 25 })
  })
})

describe('isSoftwareRenderer', () => {
  it('spots SwiftShader and friends', () => {
    expect(isSoftwareRenderer(SW.renderer)).toBe(true)
    expect(isSoftwareRenderer(HW.renderer)).toBe(false)
  })
})
