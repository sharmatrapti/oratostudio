// WP 2.11: the WebM reader on the packed files. Nikki's mid file (committed with WP 2.9) is
// VP9 with alpha from ffmpeg: every frame carries an alpha plane, a keyframe every 30 frames,
// 30 fps timing. The CreateStudio export (Jack, not in git) is read when it is on the machine.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { feedStart, frameIndexAt, guessedMatrix, isVp9Key } from './frames.js'
import { codecString, demuxWebm, keyframeBefore, WebmError } from './webm.js'

const repoRoot = join(import.meta.dirname, '..', '..', '..', '..')
const nikki = join(repoRoot, 'packages', 'assets', 'characters', 'nikki', 'mid.webm')
const nikkiMask = join(repoRoot, 'packages', 'assets', 'characters', 'nikki', 'mid.mask.webm')
interface PackedAction {
  start: number
  end: number
  speech?: { moving: number; still: number }
}
/** Frames in the pack: where its last action, or speaking version, ends, at 30 fps. */
const TOTAL = existsSync(nikki)
  ? Math.round(
      30 *
        Math.max(
          ...Object.values(
            JSON.parse(readFileSync(join(nikki, '..', 'info.json'), 'utf8')).actions as Record<
              string,
              PackedAction
            >,
          ).map((a) =>
            Math.max(
              a.end,
              Math.max(a.speech?.still ?? 0, a.speech?.moving ?? 0) + a.end - a.start,
            ),
          ),
        ),
    )
  : 0
const jack = join(repoRoot, 'art', 'createstudio', 'jack', 'jack-gate.webm')

describe.skipIf(!existsSync(nikki))('demuxWebm on Nikki (ffmpeg VP9 with alpha)', () => {
  const v = demuxWebm(new Uint8Array(readFileSync(nikki)))

  it('finds the VP9 video track at its size', () => {
    expect(v.codecId).toBe('V_VP9')
    expect(v.codec).toMatch(/^vp09\.00\.\d\d\.08$/)
    expect(v.width).toBe(1080)
    expect(v.height).toBe(1080)
    expect(v.timecodeScale).toBe(1_000_000)
  })

  it('reads every frame with its alpha plane, 30 fps, a keyframe every 30 frames', () => {
    expect(v.frames.length).toBe(TOTAL)
    for (const f of v.frames) {
      expect(f.data.length, `frame ${f.index}`).toBeGreaterThan(0)
      expect(f.alpha?.length ?? 0, `alpha of frame ${f.index}`).toBeGreaterThan(0)
      expect(Math.abs(f.timeMs - (f.index * 1000) / 30), `time of frame ${f.index}`).toBeLessThan(1)
      expect(f.key, `keyframe flag of frame ${f.index}`).toBe(f.index % 30 === 0)
    }
    expect(keyframeBefore(v.frames, 45)).toBe(30)
    expect(keyframeBefore(v.frames, 30)).toBe(30)
    expect(keyframeBefore(v.frames, 29)).toBe(0)
  })

  it('reads the mask file the same way', () => {
    const m = demuxWebm(new Uint8Array(readFileSync(nikkiMask)))
    expect(m.frames.length).toBe(TOTAL)
    expect(m.frames.every((f) => f.alpha && f.alpha.length > 0)).toBe(true)
  })
})

describe.skipIf(!existsSync(jack))('demuxWebm on the CreateStudio export', () => {
  it('reads Jack: VP9 with alpha, 19 s at 30 fps', () => {
    const v = demuxWebm(new Uint8Array(readFileSync(jack)))
    expect(v.codecId).toBe('V_VP9')
    expect(v.width).toBe(1080)
    expect(v.frames.length).toBe(570)
    expect(v.frames[0]!.key).toBe(true)
    expect(v.frames.filter((f) => f.alpha).length).toBe(570)
    expect(v.frames.filter((f) => f.key).length).toBeGreaterThan(1)
  })
})

describe('codecString', () => {
  it('builds VP9 and AVC strings and refuses the rest', () => {
    expect(codecString('V_VP9', null)).toBe('vp09.00.10.08')
    expect(codecString('V_VP9', new Uint8Array([1, 1, 2, 2, 1, 31, 3, 1, 10]))).toBe(
      'vp09.02.31.10',
    )
    expect(codecString('V_MPEG4/ISO/AVC', new Uint8Array([1, 0x64, 0x00, 0x1f, 0xff]))).toBe(
      'avc1.64001f',
    )
    expect(codecString('V_AV1', null)).toBeNull()
  })
})

describe('demuxWebm errors', () => {
  it('names a file that is not WebM', () => {
    expect(() => demuxWebm(new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70]))).toThrow(
      WebmError,
    )
  })
})

describe('which frame, and where to decode from (WP 2.11)', () => {
  it('finds the frame on screen at a time', () => {
    const times = [0, 33, 67, 100]
    expect(frameIndexAt(times, -5)).toBe(0)
    expect(frameIndexAt(times, 50)).toBe(1)
    expect(frameIndexAt(times, 67)).toBe(2)
    expect(frameIndexAt(times, 900)).toBe(3)
  })

  it('goes on forward, and starts again at a keyframe for a jump', () => {
    const keys = Array.from({ length: 90 }, (_, i) => i % 30 === 0)
    // Nothing decoded yet.
    expect(feedStart(keys, -1, 45, -1)).toEqual({ from: 30, restart: true })
    // The next frame, already fed ahead.
    expect(feedStart(keys, 52, 46, 45)).toEqual({ from: 52, restart: false })
    // Across a keyframe in order.
    expect(feedStart(keys, 30, 30, 29)).toEqual({ from: 30, restart: false })
    // Back to a loop's start, and a jump past a keyframe.
    expect(feedStart(keys, 52, 40, 45)).toEqual({ from: 30, restart: true })
    expect(feedStart(keys, 12, 75, 5)).toEqual({ from: 60, restart: true })
  })

  it("takes Chrome's guess for a stream that names no colour matrix", () => {
    const unnamed = new Uint8Array([0x82, 0x49, 0x83, 0x42, 0x00])
    expect(guessedMatrix(unnamed, 540)).toBe('smpte170m')
    expect(guessedMatrix(unnamed, 1080)).toBe('bt709')
    expect(guessedMatrix(new Uint8Array([0x82, 0x49, 0x83, 0x42, 0x40]), 540)).toBeNull()
  })

  it('reads the keyframe bit of a VP9 frame', () => {
    expect(isVp9Key(new Uint8Array([0x82]))).toBe(true)
    expect(isVp9Key(new Uint8Array([0x86]))).toBe(false)
    expect(isVp9Key(new Uint8Array([0x8a]))).toBe(false)
  })
})
