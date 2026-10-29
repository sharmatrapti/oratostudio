// Slot design rules from spec 07 section 5.1, checked on the slot JSON for all three aspects.
import { describe, expect, it } from 'vitest'
import {
  SAFE_PCT,
  SLOT_NAMES,
  SLOT_TABLES,
  TITLE_SAFE_PCT,
  type SlotBoxPct,
  type SlotName,
} from '../src/index.js'

const disjoint = (a: SlotBoxPct, b: SlotBoxPct) =>
  a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y

const DISJOINT_PAIRS: Array<[SlotName, SlotName]> = [
  ['corner-tl', 'title-top'],
  ['corner-tr', 'title-top'],
  ['corner-bl', 'title-top'],
  ['corner-br', 'title-top'],
  ['title-top', 'split-left'],
  ['title-top', 'split-right'],
  ['title-top', 'character-left'],
  ['title-top', 'character-right'],
  ['title-top', 'lower-third'],
  ['character-left', 'split-right'],
  ['character-right', 'split-left'],
  ['title-center', 'lower-third'],
  ['lower-third', 'caption'],
  ['lower-third', 'corner-bl'],
  ['lower-third', 'corner-br'],
]

for (const [aspect, table] of Object.entries(SLOT_TABLES)) {
  describe(`slot table ${aspect}`, () => {
    it('defines every slot name once with sane boxes', () => {
      expect(Object.keys(table.slots).sort()).toEqual([...SLOT_NAMES].sort())
      for (const [name, s] of Object.entries(table.slots)) {
        expect(s.w, name).toBeGreaterThan(0)
        expect(s.h, name).toBeGreaterThan(0)
        expect(s.x + s.w, name).toBeLessThanOrEqual(100)
        expect(s.y + s.h, name).toBeLessThanOrEqual(100)
      }
    })

    it('every slot except full-bleed is inside the safe area (characters may touch the bottom)', () => {
      for (const [name, s] of Object.entries(table.slots)) {
        if (name === 'full-bleed') continue
        expect(s.x, `${name} left`).toBeGreaterThanOrEqual(SAFE_PCT)
        expect(s.y, `${name} top`).toBeGreaterThanOrEqual(SAFE_PCT)
        expect(s.x + s.w, `${name} right`).toBeLessThanOrEqual(100 - SAFE_PCT)
        const bottomLimit = name.startsWith('character-') ? 100 : 100 - SAFE_PCT
        expect(s.y + s.h, `${name} bottom`).toBeLessThanOrEqual(bottomLimit)
      }
    })

    it('titles are inside the title-safe area', () => {
      for (const name of ['title-top', 'title-center'] as const) {
        const s = table.slots[name]
        expect(s.x).toBeGreaterThanOrEqual(TITLE_SAFE_PCT)
        expect(s.y).toBeGreaterThanOrEqual(TITLE_SAFE_PCT)
        expect(s.x + s.w).toBeLessThanOrEqual(100 - TITLE_SAFE_PCT)
        expect(s.y + s.h).toBeLessThanOrEqual(100 - TITLE_SAFE_PCT)
      }
    })

    it('the guaranteed pairs do not overlap', () => {
      for (const [a, b] of DISJOINT_PAIRS) {
        expect(disjoint(table.slots[a], table.slots[b]), `${a} vs ${b}`).toBe(true)
      }
    })

    if (table.platformZones) {
      it('only full-bleed and characters enter the platform-UI zones', () => {
        const { bottomPct, rightPct } = table.platformZones
        for (const [name, s] of Object.entries(table.slots)) {
          if (name === 'full-bleed' || name.startsWith('character-')) continue
          expect(s.y + s.h, `${name} bottom zone`).toBeLessThanOrEqual(100 - bottomPct)
          expect(s.x + s.w, `${name} right zone`).toBeLessThanOrEqual(100 - rightPct)
        }
      })
    }
  })
}
