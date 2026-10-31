import { describe, expect, it } from 'vitest'
import { parseScene, sceneJsonSchema, validateScene, SceneValidationError } from '../src/index.js'
import { invalidFixtureNames, loadFixture } from './fixtures.js'

describe('valid fixtures', () => {
  for (const name of ['m0.json', 'ten-edits-start.json', 'm1-acceptance-start.json']) {
    it(`${name} parses and gets defaults`, () => {
      const r = parseScene(loadFixture(name))
      expect(r.ok, JSON.stringify(r)).toBe(true)
      if (!r.ok) return
      expect(r.scene.settings.fps).toBe(30)
      expect(r.scene.settings.palette.brand).toBe('#1F6FEB')
      expect(r.scene.settings.transparent).toBe(false)
    })
  }

  it('a minimal scene needs only version and one section', () => {
    const scene = validateScene({ version: 1, scenes: [{ id: 's1', duration: 2, elements: [] }] })
    expect(scene.settings.aspect).toBe('16:9')
    expect(scene.settings.background).toBe('bg')
    expect(scene.audio).toEqual([])
  })
})

describe('invalid fixtures: every message names the field and a nearest value', () => {
  const expectations: Record<string, { path: RegExp; message: RegExp }> = {
    'invalid-slot.json': {
      path: /scenes\[0\]\.elements\[0\]\.placement\.slot/,
      message: /slot "bottom" unknown; did you mean "lower-third"\?/,
    },
    'invalid-timing-cycle.json': {
      path: /scenes\[0\]\.elements\[\d\]\.timeline\.start/,
      message:
        /timing cycle between "t[12]" and "t[12]".*t1 after t2.*t2 after t1|timing cycle between "t[12]" and "t[12]".*t2 after t1.*t1 after t2/,
    },
    'invalid-unknown-ref.json': {
      path: /scenes\[0\]\.elements\[1\]\.timeline\.start/,
      message: /sub after titel \+0\.5: unknown id "titel"; did you mean "title"\?/,
    },
    'invalid-preset.json': {
      path: /scenes\[0\]\.elements\[0\]\.animations\[0\]\.preset/,
      message: /in preset "zoom in" unknown; did you mean "scale-up"\?/,
    },
    'invalid-asset.json': {
      path: /scenes\[0\]\.elements\[0\]\.asset/,
      message: /asset "logo2" unknown; did you mean "logo"\?/,
    },
    'invalid-color.json': {
      path: /settings\.background/,
      message: /colour "navyy" unknown; did you mean "navy"\?/,
    },
    'invalid-aspect.json': {
      path: /settings\.aspect/,
      message: /aspect "4:3" unknown; did you mean "[^"]+"\?.*Valid: 16:9, 9:16, 1:1, custom/,
    },
    'invalid-missing-text.json': {
      path: /scenes\[0\]\.elements\[0\]\.text/,
      message: /required \(expected string\)/,
    },
    'invalid-timing-syntax.json': {
      path: /scenes\[0\]\.elements\[0\]\.timeline\.start/,
      message: /timing "later" not understood; use a number of seconds, "after <id>"/,
    },
  }

  it('every invalid fixture has an expectation', () => {
    expect(invalidFixtureNames()).toEqual(Object.keys(expectations).sort())
  })

  for (const [name, exp] of Object.entries(expectations)) {
    it(name, () => {
      const r = parseScene(loadFixture(name))
      expect(r.ok).toBe(false)
      if (r.ok) return
      const hit = r.errors.find((e) => exp.path.test(e) && exp.message.test(e))
      expect(hit, `errors were:\n  ${r.errors.join('\n  ')}`).toBeDefined()
    })
  }

  it('the timing cycle names both ids', () => {
    const r = parseScene(loadFixture('invalid-timing-cycle.json'))
    expect(r.ok).toBe(false)
    if (r.ok) return
    const cycle = r.errors.find((e) => e.includes('timing cycle'))!
    expect(cycle).toContain('"t1"')
    expect(cycle).toContain('"t2"')
  })

  it('validateScene throws SceneValidationError carrying the messages', () => {
    expect(() => validateScene(loadFixture('invalid-slot.json'))).toThrow(SceneValidationError)
  })
})

describe('JSON Schema export', () => {
  it('describes the scene with its enums inline', () => {
    const js = sceneJsonSchema()
    const text = JSON.stringify(js)
    expect(text).toContain('"lower-third"')
    expect(text).toContain('"crosszoom"')
    expect(text).toContain('"title"')
    expect(js.$schema).toMatch(/json-schema/)
  })
})
