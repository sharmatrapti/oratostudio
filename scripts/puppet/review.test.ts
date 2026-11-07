// WP 2.7, the review sheet: cell specs parse with field-named refusals, a colour multiplies into
// the beauty frame through the mask only where the mask is white, and a sheet of the synthetic
// puppet lays its cells out at the cell size with a face crop and a mirrored cell.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { COLOURS, makePuppetSource } from './fixture-puppet.ts'
import { parseCell, renderCell, renderSheet, tintFrame } from './review.ts'

let tmp: string
let src: string
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'oratostudio-review-'))
  src = makePuppetSource(join(tmp, 'src'))
})
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true })
})

function pixel(p: PNG, x: number, y: number): number[] {
  const i = (y * p.width + x) * 4
  return [...p.data.subarray(i, i + 4)]
}

describe('parseCell', () => {
  it('reads action, frame, caption, mirror, mask, hide, tint, crop and shapes', () => {
    expect(parseCell('idle:1|home|mirror|hide=shade;outline|tint=#3B6EA8')).toEqual({
      action: 'idle',
      frame: 1,
      caption: 'home',
      mirror: true,
      hide: ['shade', 'outline'],
      tint: '#3B6EA8',
    })
    expect(parseCell('talk:220|mask|crop=10;20;30;40|shapes=mouth:open;eyes:closed')).toEqual({
      action: 'talk',
      frame: 220,
      mask: true,
      crop: { x: 10, y: 20, width: 30, height: 40 },
      shapes: { mouth: 'open', eyes: 'closed' },
    })
    expect(() => parseCell('idle')).toThrow(/starts with <action>:<frame>/)
    expect(() => parseCell('idle:1|a|b')).toThrow(/"b" is not a caption/)
    expect(() => parseCell('idle:1|crop=1;2')).toThrow(/crop= takes x;y;width;height/)
    expect(() => parseCell('idle:1|shapes=mouth')).toThrow(/shapes= takes part:shape/)
  })
})

describe('tintFrame', () => {
  it('multiplies the colour in where the mask is white and leaves the rest', () => {
    const beauty = new PNG({ width: 2, height: 1 })
    beauty.data.set([200, 200, 200, 255, 200, 200, 200, 255])
    const mask = new PNG({ width: 2, height: 1 })
    mask.data.set([255, 255, 255, 255, 0, 0, 0, 255])
    const out = tintFrame(beauty, mask, '#ff8000')
    expect(pixel(out, 0, 0)).toEqual([200, 100, 0, 255])
    expect(pixel(out, 1, 0)).toEqual([200, 200, 200, 255])
    expect(() => tintFrame(beauty, mask, 'blue')).toThrow(/not #rrggbb/)
  })
})

describe('renderCell and renderSheet', () => {
  it('tints the jacket, crops a window, mirrors, and overrides shapes', () => {
    const tinted = renderCell(src, { action: 'idle', frame: 1, tint: '#0000ff' }, 216)
    expect(pixel(tinted, 108, 120)).toEqual([0, 0, 255, 255])
    expect(pixel(tinted, 108, 150).slice(0, 3)).toEqual([0x55, 0xaa, 0x77])
    const face = renderCell(
      src,
      { action: 'idle', frame: 1, crop: { x: 60, y: 20, width: 100, height: 80 } },
      200,
    )
    expect([face.width, face.height]).toEqual([200, 160])
    // The nose at (132, 60) sits at (72, 40) of the window, scaled by 2.
    expect(pixel(face, 144, 80).slice(0, 3)).toEqual([0xee, 0x88, 0x88])
    const open = renderCell(src, { action: 'idle', frame: 1, shapes: { mouth: 'open' } }, 216)
    expect(pixel(open, 108, 74).slice(0, 3)).toEqual([0x66, 0x00, 0x00])
    expect(() =>
      renderCell(src, { action: 'idle', frame: 1, shapes: { mouth: 'opne' } }, 216),
    ).toThrow(/nearest is "open"/)
    const mask = renderCell(src, { action: 'idle', frame: 1, mask: true }, 216)
    expect(pixel(mask, 108, 120)).toEqual([255, 255, 255, 255])
    expect(pixel(mask, 10, 10)).toEqual([0, 0, 0, 255])
  })

  it('lays the cells out in a grid with a caption band under each', () => {
    const sheet = PNG.sync.read(
      renderSheet(
        src,
        [parseCell('idle:1|a'), parseCell('idle:1|b|mirror'), parseCell('wave:117|c|tint=#ff0000')],
        {
          cell: 108,
          cols: 2,
        },
      ),
    )
    // 2 columns of 108 px cells with 24 px gaps; 2 rows of 108 + 36 caption.
    expect([sheet.width, sheet.height]).toEqual([24 + 2 * 132, 24 + 2 * (108 + 36 + 24)])
    // The nose on the left cell's right, on the right cell's left (mirrored), at half scale.
    expect(pixel(sheet, 24 + 66, 24 + 30).slice(0, 3)).toEqual([0xee, 0x88, 0x88])
    expect(pixel(sheet, 24 + 132 + 108 - 66, 24 + 30).slice(0, 3)).toEqual([0xee, 0x88, 0x88])
    // The third cell's swatch is red.
    expect(pixel(sheet, 24 + 8 + 2, 24 + 168 + 108 + 8 + 2).slice(0, 3)).toEqual([255, 0, 0])
    expect(COLOURS.nose).toBe('#ee8888')
  })
})
