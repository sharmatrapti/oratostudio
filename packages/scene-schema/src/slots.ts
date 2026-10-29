import table16x9 from './slots/16x9.json'
import table1x1 from './slots/1x1.json'
import table9x16 from './slots/9x16.json'
import type { Anchor, Aspect, SlotName } from './vocabulary.js'

export interface SlotBoxPct {
  x: number
  y: number
  w: number
  h: number
  anchor: Anchor
}

export interface SlotTable {
  aspect: Aspect
  note?: string
  platformZones?: { bottomPct: number; rightPct: number }
  slots: Record<SlotName, SlotBoxPct>
}

export const SLOT_TABLES: Record<Exclude<Aspect, 'custom'>, SlotTable> = {
  '16:9': table16x9 as SlotTable,
  '9:16': table9x16 as SlotTable,
  '1:1': table1x1 as SlotTable,
}

/** Safe-area insets in percent (spec 5.1). */
export const SAFE_PCT = 5
export const TITLE_SAFE_PCT = 10

/** Default frame sizes per aspect. `custom` needs explicit width and height. */
export const FRAME_SIZES: Record<Exclude<Aspect, 'custom'>, { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
}

/**
 * The slot table used for a frame: by aspect name, or for `custom` the closest standard aspect
 * by width/height ratio (slots are percentages, so they still apply).
 */
export function slotTableFor(aspect: Aspect, width: number, height: number): SlotTable {
  if (aspect !== 'custom') return SLOT_TABLES[aspect]
  const ratio = width / height
  const candidates: Array<[Exclude<Aspect, 'custom'>, number]> = [
    ['16:9', 16 / 9],
    ['9:16', 9 / 16],
    ['1:1', 1],
  ]
  candidates.sort((a, b) => Math.abs(a[1] - ratio) - Math.abs(b[1] - ratio))
  return SLOT_TABLES[candidates[0]![0]]
}

export interface PxBox {
  x: number
  y: number
  w: number
  h: number
}

export function slotToPx(slot: SlotBoxPct, width: number, height: number): PxBox {
  return {
    x: (slot.x / 100) * width,
    y: (slot.y / 100) * height,
    w: (slot.w / 100) * width,
    h: (slot.h / 100) * height,
  }
}
