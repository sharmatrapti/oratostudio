import { REST, type PresetT } from '@oratostudio/scene-schema'
import { describe, expect, it } from 'vitest'
import {
  composeStates,
  initialState,
  placeState,
  presetSegments,
  scheduleAnimation,
} from './compile.js'
import { runs } from './split.js'
import { findPreset, presetKeys } from './presets.js'

const frame = { width: 1000, height: 500 }
const rest = {
  left: 10,
  top: 20,
  scaleX: 1,
  scaleY: 1,
  angle: 0,
  opacity: 1,
  width: 100,
  height: 50,
}

describe('composeStates', () => {
  it('multiplies opacity and scale, adds the rest', () => {
    const s = composeStates([
      { ...REST, opacity: 0.5, scale: 2, x: 0.25, rotate: 10 },
      { ...REST, opacity: 0.5, scale: 1.5, x: 0.25, y: -0.125, blur: 3 },
    ])
    expect(s).toEqual({ opacity: 0.25, scale: 3, x: 0.5, y: -0.125, rotate: 10, blur: 3 })
  })
  it('is rest for no states', () => {
    expect(composeStates([])).toEqual(REST)
  })
})

describe('placeState', () => {
  it('leaves a resting object where it was', () => {
    expect(placeState(rest, { ...REST }, frame)).toEqual({
      left: 10,
      top: 20,
      scaleX: 1,
      scaleY: 1,
      angle: 0,
      opacity: 1,
      blur: 0,
    })
  })
  it('scales about the centre', () => {
    const p = placeState(rest, { ...REST, scale: 2 }, frame)
    expect(p.left).toBeCloseTo(-40)
    expect(p.top).toBeCloseTo(-5)
    expect(p.scaleX).toBe(2)
  })
  it('rotates about the centre: the corner lands where the rotated box puts it', () => {
    const p = placeState(rest, { ...REST, rotate: 90 }, frame)
    expect(p.left).toBeCloseTo(85)
    expect(p.top).toBeCloseTo(-5)
    expect(p.angle).toBe(90)
  })
  it('moves by fractions of the frame and scales blur with the frame height', () => {
    const p = placeState(rest, { ...REST, x: 0.1, y: 0.2, blur: 24 }, frame)
    expect(p.left).toBeCloseTo(110)
    expect(p.top).toBeCloseTo(120)
    expect(p.blur).toBeCloseTo((24 * 500) / 1080)
  })
  it('multiplies the resting opacity', () => {
    expect(placeState({ ...rest, opacity: 0.5 }, { ...REST, opacity: 0.5 }, frame).opacity).toBe(
      0.25,
    )
  })
})

describe('presetSegments', () => {
  const preset: PresetT = {
    name: 'test',
    type: 'loop',
    description: 'two tracks',
    duration: 2,
    ease: 'sine.inOut',
    params: { peak: 1.1 },
    properties: [
      {
        name: 'scale',
        keyframes: [
          { time: 0, value: 1 },
          { time: 0.5, value: '$peak' },
          { time: 1, value: 1 },
        ],
      },
      {
        name: 'opacity',
        keyframes: [
          { time: 0, value: 0 },
          { time: 1, value: 1, ease: 'none' },
        ],
      },
    ],
  }
  it('makes one tween per keyframe pair, timed by the animation duration', () => {
    const segs = presetSegments(preset, 4, { animation: 'power2.out' })
    expect(segs).toEqual([
      { property: 'scale', from: 1, to: 1.1, at: 0, duration: 2, ease: 'power2.out' },
      { property: 'scale', from: 1.1, to: 1, at: 2, duration: 2, ease: 'power2.out' },
      { property: 'opacity', from: 0, to: 1, at: 0, duration: 4, ease: 'none' },
    ])
  })
  it('a variant ease drives motion but never opacity; the preset ease is the fallback', () => {
    const noKfEase: PresetT = {
      ...preset,
      properties: [
        {
          name: 'x',
          keyframes: [
            { time: 0, value: -1 },
            { time: 1, value: 0 },
          ],
        },
        {
          name: 'opacity',
          keyframes: [
            { time: 0, value: 0 },
            { time: 1, value: 1 },
          ],
        },
      ],
    }
    const withVariant = presetSegments(noKfEase, 1, { variant: 'back.out(1.7)' })
    expect(withVariant.map((s) => s.ease)).toEqual(['back.out(1.7)', 'sine.inOut'])
    const explicit = presetSegments(noKfEase, 1, { animation: 'none', variant: 'back.out(1.7)' })
    expect(explicit.map((s) => s.ease)).toEqual(['none', 'none'])
    expect(presetSegments(noKfEase, 1, {}).map((s) => s.ease)).toEqual(['sine.inOut', 'sine.inOut'])
  })
  it('starts every track at its first keyframe', () => {
    expect(initialState(preset)).toEqual({ ...REST, scale: 1, opacity: 0 })
  })
})

describe('scheduleAnimation', () => {
  const el = { start: 2, end: 6 }
  it('in starts at the element start plus delay', () => {
    expect(scheduleAnimation({ type: 'in', delay: 0.5 }, el, 1, 0, 1)).toEqual({
      at: 2.5,
      repeat: 0,
    })
  })
  it('out ends at the element end minus delay', () => {
    expect(scheduleAnimation({ type: 'out', delay: 0.5 }, el, 1, 0, 1)).toEqual({
      at: 4.5,
      repeat: 0,
    })
  })
  it('loops repeat until the element end', () => {
    expect(scheduleAnimation({ type: 'loop' }, el, 1.5, 0, 1)).toEqual({ at: 2, repeat: 2 })
  })
  it('staggers fragments: in forward from the start, out so the last one ends at the end', () => {
    const split = { by: 'word' as const, stagger: 0.1 }
    expect(scheduleAnimation({ type: 'in', split }, el, 1, 2, 3)!.at).toBeCloseTo(2.2)
    expect(scheduleAnimation({ type: 'out', split }, el, 1, 2, 3)!.at).toBeCloseTo(5)
    expect(scheduleAnimation({ type: 'out', split }, el, 1, 0, 3)!.at).toBeCloseTo(4.8)
  })
  it('skips an animation that starts after the element has ended', () => {
    expect(scheduleAnimation({ type: 'in', delay: 10 }, el, 1, 0, 1)).toBeNull()
  })
})

describe('presets bundled into the page', () => {
  it('loads every vocabulary preset from the assets package', () => {
    expect(presetKeys()).toContain('in-fade')
    expect(presetKeys()).toContain('out-slide-left')
    expect(presetKeys()).toContain('loop-pulse')
    expect(presetKeys().length).toBe(23)
    expect(findPreset('in', 'slide-left-bounce').name).toBe('slide-left')
    expect(() => findPreset('loop', 'fade')).toThrow(/unknown loop preset/)
  })
})

describe('split runs', () => {
  const line = [...'Hi there']
  it('words are runs of non-space graphemes', () => {
    expect(runs(line, 'word')).toEqual([
      [0, 2],
      [3, 8],
    ])
  })
  it('letters skip whitespace', () => {
    expect(runs(line, 'letter').length).toBe(7)
  })
})
