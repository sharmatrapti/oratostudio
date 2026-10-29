import { describe, expect, it } from 'vitest'
import {
  editDistance,
  IN_OUT_PRESETS,
  nearest,
  parseTiming,
  SIZE_WORDS,
  SLOT_NAMES,
  TRANSITIONS,
  unknownWordMessage,
} from '../src/index.js'

describe('nearest()', () => {
  it('edit distance', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3)
    expect(editDistance('Fade', 'fade')).toBe(0)
  })

  it('synonyms win over spelling', () => {
    expect(nearest('bottom', SLOT_NAMES)).toMatchObject({ value: 'lower-third', synonym: true })
    expect(nearest('top right', SLOT_NAMES)?.value).toBe('corner-tr')
    expect(nearest('huge', SIZE_WORDS)?.value).toBe('xxl')
    expect(nearest('zoom in', IN_OUT_PRESETS)?.value).toBe('scale-up')
    expect(nearest('dissolve', TRANSITIONS)?.value).toBe('crossfade')
  })

  it('misspellings and prefixes', () => {
    expect(nearest('lower-thrid', SLOT_NAMES)?.value).toBe('lower-third')
    expect(nearest('corner', SLOT_NAMES)?.value).toBe('corner-tl')
    expect(nearest('slide-lft', IN_OUT_PRESETS)?.value).toBe('slide-left')
    expect(nearest('xxxl', SIZE_WORDS)?.value).toBe('xxl')
  })

  it('formats the corrective message', () => {
    expect(unknownWordMessage('slot', 'bottom', SLOT_NAMES)).toBe(
      'slot "bottom" unknown; did you mean "lower-third"?',
    )
    expect(unknownWordMessage('size', 'enormous', SIZE_WORDS)).toMatch(
      /Valid: xs, s, m, l, xl, xxl\./,
    )
  })
})

describe('parseTiming()', () => {
  it('accepts the grammar', () => {
    expect(parseTiming(2.5)).toEqual({ kind: 'absolute', seconds: 2.5 })
    expect(parseTiming('after t1')).toEqual({ kind: 'after', id: 't1', offset: 0 })
    expect(parseTiming('after t1 +0.5')).toEqual({ kind: 'after', id: 't1', offset: 0.5 })
    expect(parseTiming('with c1 -1')).toEqual({ kind: 'with', id: 'c1', offset: -1 })
    expect(parseTiming('match vo1')).toEqual({ kind: 'match', id: 'vo1' })
    expect(parseTiming('until end', true)).toEqual({ kind: 'untilEnd' })
  })

  it('rejects what it does not know', () => {
    expect(parseTiming('until end')).toBeNull()
    expect(parseTiming('later')).toBeNull()
    expect(parseTiming('after')).toBeNull()
    expect(parseTiming(-1)).toBeNull()
  })
})
