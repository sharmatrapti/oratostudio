import { describe, expect, it } from 'vitest'
import { Preset, keyframeValue, splitPresetName, variantEase } from './presets.js'

describe('preset helpers', () => {
  it('splits the variant suffix off a vocabulary name', () => {
    expect(splitPresetName('slide-left-bounce')).toEqual({ base: 'slide-left', variant: 'bounce' })
    expect(splitPresetName('fade')).toEqual({ base: 'fade', variant: null })
    expect(splitPresetName('scale-up-back')).toEqual({ base: 'scale-up', variant: 'back' })
  })

  it('variants overshoot on the way in and anticipate on the way out', () => {
    expect(variantEase('back', 'in')).toBe('back.out(1.7)')
    expect(variantEase('back', 'out')).toBe('back.in(1.7)')
    expect(variantEase('bounce', 'in')).toBe('bounce.out')
    expect(variantEase('elastic', 'out')).toBe('elastic.in(1, 0.5)')
  })

  it('substitutes $param and -$param', () => {
    expect(keyframeValue(0.5, {})).toBe(0.5)
    expect(keyframeValue('$distance', { distance: 0.15 })).toBe(0.15)
    expect(keyframeValue('-$distance', { distance: 0.15 })).toBe(-0.15)
    expect(() => keyframeValue('$nope', {})).toThrow(/no value/)
  })

  it('rejects tracks that do not span 0..1 in increasing order', () => {
    const base = { name: 'x', type: 'in', description: 'd', duration: 1, ease: 'none' }
    const ok = Preset.safeParse({
      ...base,
      properties: [
        {
          name: 'opacity',
          keyframes: [
            { time: 0, value: 0 },
            { time: 1, value: 1 },
          ],
        },
      ],
    })
    expect(ok.success).toBe(true)
    const bad = Preset.safeParse({
      ...base,
      properties: [
        {
          name: 'opacity',
          keyframes: [
            { time: 0.2, value: 0 },
            { time: 1, value: 1 },
          ],
        },
      ],
    })
    expect(bad.success).toBe(false)
    const unknown = Preset.safeParse({
      ...base,
      properties: [
        {
          name: 'skew',
          keyframes: [
            { time: 0, value: 0 },
            { time: 1, value: 1 },
          ],
        },
      ],
    })
    expect(unknown.success).toBe(false)
  })
})
