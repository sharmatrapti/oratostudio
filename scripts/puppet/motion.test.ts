// WP 2.10, the motion check: the strip picks evenly spaced frames with the action's ends and
// the loop's ends always on it; a frame flattens onto its background; the check on the
// synthetic puppet writes a strip per action with the loop frames on the blue band, measures
// a closed loop as seamless and a moving action as moving, writes the report, and refuses an
// unknown action with the nearest name. No ffmpeg here: the clips are off.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ACTIONS, makePuppetSource } from './fixture-puppet.ts'
import { change, flatten, motionCheck, stripFrames } from './motion.ts'

let tmp: string
let src: string
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'oratostudio-motion-'))
  src = makePuppetSource(join(tmp, 'src'))
})
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true })
})

function pixel(p: PNG, x: number, y: number): number[] {
  const i = (y * p.width + x) * 4
  return [...p.data.subarray(i, i + 4)]
}

describe('stripFrames', () => {
  it('keeps the count, the ends and the loop ends, in order', () => {
    const picked = stripFrames([101, 130], [110, 124], 12)
    expect(picked).toHaveLength(12)
    expect(picked).toEqual([...picked].sort((a, b) => a - b))
    for (const f of [101, 110, 124, 130]) expect(picked).toContain(f)
  })
  it('never asks for more frames than the action has', () => {
    expect(stripFrames([1, 5], [2, 4], 12)).toEqual([1, 2, 3, 4, 5])
  })
})

describe('flatten and change', () => {
  it('flattens onto the background and measures the mean difference', () => {
    const png = new PNG({ width: 2, height: 1 })
    png.data.set([255, 0, 0, 255, 0, 0, 0, 0])
    const flat = flatten(png, [10, 20, 30])
    expect(pixel(flat, 0, 0)).toEqual([255, 0, 0, 255])
    expect(pixel(flat, 1, 0)).toEqual([10, 20, 30, 255])
    const other = flatten(png, [10, 20, 30])
    expect(change(flat, other)).toBe(0)
    other.data[0] = 195
    expect(change(flat, other)).toBeCloseTo(60 / 6)
  })
})

describe('motionCheck on the synthetic puppet', () => {
  it('writes a strip per action, measures the loops and writes the report', () => {
    const out = join(tmp, 'preview')
    const r = motionCheck(src, { out, size: 108, strip: 6, cols: 6, video: false })
    expect(r.actions.map((a) => a.name)).toEqual(['idle', 'wave', 'talk'])
    expect(r.width).toBe(108)
    expect(r.tint).toBe('#3B6EA8')
    expect(r.all).toBeUndefined()
    for (const a of r.actions) {
      expect(existsSync(a.strip)).toBe(true)
      expect(a.clip).toBeUndefined()
      expect(a.stripFrames).toHaveLength(6)
      expect(a.seam, `${a.name} wraps`).toBe(false)
      const sheet = PNG.sync.read(readFileSync(a.strip))
      // Six cells in one row, each 108 wide with a 36 px band under it and 16 px gaps.
      expect(sheet.width).toBe(16 + 6 * (108 + 16))
      expect(sheet.height).toBe(16 + 108 + 36 + 16)
      // The first cell is the action's first frame, before the loop unless the loop starts
      // there: its band is dark, and a loop frame's band is blue.
      const band = (i: number) => pixel(sheet, 16 + i * (108 + 16) + 100, 16 + 108 + 30)
      const loop = ACTIONS[a.name as keyof typeof ACTIONS].loop
      a.stripFrames.forEach((f, i) => {
        const inLoop = f >= loop[0] && f <= loop[1]
        expect(band(i), `${a.name} frame ${f}`).toEqual(
          inLoop ? [59, 110, 168, 255] : [30, 28, 26, 255],
        )
      })
    }
    const wave = r.actions.find((a) => a.name === 'wave')!
    expect(wave.motion).toBeGreaterThan(1)
    expect(wave.usual).toBeGreaterThan(0)
    const md = readFileSync(r.report, 'utf8')
    expect(md).toContain('| wave |')
    expect(md).toContain('![wave strip](wave.strip.png)')
    expect(md).not.toContain('.mp4')
  })

  it('refuses an unknown action with the nearest name, and an odd size', () => {
    expect(() => motionCheck(src, { out: join(tmp, 'x'), only: ['wav'], video: false })).toThrow(
      /--only wav: no such action; nearest is "wave"/,
    )
    expect(() => motionCheck(src, { out: join(tmp, 'x'), size: 107, video: false })).toThrow(
      /--size 107/,
    )
  })
})
