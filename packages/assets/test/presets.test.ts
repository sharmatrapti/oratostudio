import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  IN_OUT_PRESETS,
  LOOP_PRESETS,
  Preset,
  REST,
  keyframeValue,
  presetKey,
  splitPresetName,
  TRANSITIONS,
  TransitionPresets,
  type PresetT,
} from '@oratostudio/scene-schema'
import { describe, expect, it } from 'vitest'

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'presets', 'animations')

const files = readdirSync(dir).filter((f) => f.endsWith('.json'))
const presets = new Map<string, PresetT>()
for (const f of files) {
  presets.set(
    f.replace(/\.json$/, ''),
    Preset.parse(JSON.parse(readFileSync(join(dir, f), 'utf8'))),
  )
}

function value(p: PresetT, track: PresetT['properties'][number], i: number): number {
  return keyframeValue(track.keyframes[i]!.value, p.params)
}

describe('animation presets (spec 07, section 3.3)', () => {
  it('every file parses and is named <type>-<name>.json', () => {
    expect(files.length).toBeGreaterThan(0)
    for (const [stem, p] of presets) expect(presetKey(p.type, p.name)).toBe(stem)
  })

  it('every vocabulary name has its file, and nothing else is there', () => {
    const expected = new Set<string>()
    for (const name of IN_OUT_PRESETS) {
      const { base } = splitPresetName(name)
      expected.add(`in-${base}`)
      expected.add(`out-${base}`)
    }
    for (const name of LOOP_PRESETS) expected.add(`loop-${name}`)
    expect([...presets.keys()].sort()).toEqual([...expected].sort())
  })

  it('in presets end at rest, out presets start at rest, loops come back to their start', () => {
    for (const [stem, p] of presets) {
      for (const track of p.properties) {
        const first = value(p, track, 0)
        const last = value(p, track, track.keyframes.length - 1)
        const rest = REST[track.name]
        if (p.type === 'in') expect(last, `${stem} ${track.name} ends`).toBe(rest)
        if (p.type === 'out') expect(first, `${stem} ${track.name} starts`).toBe(rest)
        if (p.type === 'loop') expect(last, `${stem} ${track.name} loops`).toBe(first)
      }
    }
  })

  it('every preset has a description and a default duration', () => {
    for (const p of presets.values()) {
      expect(p.description.length).toBeGreaterThan(3)
      expect(p.duration).toBeGreaterThan(0)
    }
  })
})

describe('transition table (spec 07, section 7)', () => {
  it('parses and has one row per vocabulary word', () => {
    const rows = TransitionPresets.parse(
      JSON.parse(readFileSync(join(dir, '..', 'transitions.json'), 'utf8')),
    )
    expect(rows.map((r) => r.name).sort()).toEqual([...TRANSITIONS].sort())
  })
})
