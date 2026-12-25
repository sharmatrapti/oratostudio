// WP 2.2 proof: the character2d element draws the synthetic test character (spec 07, 9.1).
// Golden frames at action boundaries; the frame shown at a loop wrap is the loop's first frame
// (no seam frame); an action's crop hides what lies outside it; tint reaches the jacket through
// the mask and only when the asset has one; feet land on the slot bottom through groundY;
// a mirrored character faces the other way. The seek cost with and without a mask is printed
// and recorded in docs/04. Needs Chrome and ffmpeg (for the fixture).
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import {
  spriteFrameAt,
  validateScene,
  type ResolvedElement,
  type ResolvedScene,
} from '@oratostudio/scene-schema'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CHARACTER, ensureCharacterFixture } from '../../../scripts/fixture-character.mjs'
import { resolveAtSize } from '../src/renderVideo.js'
import { openSession, type RenderSession } from '../src/session.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const fixtures = join(repoRoot, 'fixtures')
const goldenDir = join(fixtures, 'golden')
const outDir = join(fixtures, 'out', 'golden')
const UPDATE = process.env.UPDATE_GOLDEN === '1'

const GOLDEN = { width: 960, height: 540 }
/** idle mid-loop; wave intro to loop; wave loop to exit; talk start; talk loop wrap. */
const GOLDEN_TIMES = [1, 2.5, 3.5, 4, 5.5]
const PIXEL_THRESHOLD = 0.1
const MAX_DIFF_RATIO = 0.002
const FRAME = 1 / 30
const BACKGROUND = [0x0b, 0x10, 0x21]
const BRAND = [0x1f, 0x6f, 0xeb]
/** VP9 4:2:0 and the multiply leave the flat colours a few steps off. */
const TOL = 14

let session: RenderSession
let resolved: ResolvedScene
let c1: ResolvedElement
let c2: ResolvedElement
const sceneJson = JSON.parse(readFileSync(join(fixtures, 'scenes', 'character.json'), 'utf8'))

async function frameAt(t: number): Promise<PNG> {
  const b64 = await session.page.evaluate(async (time) => {
    await window.renderer.seek(time)
    return window.renderer.captureBase64()
  }, t)
  return PNG.sync.read(Buffer.from(b64, 'base64'))
}

function px(png: PNG, x: number, y: number): [number, number, number] {
  const i = (Math.round(y) * png.width + Math.round(x)) * 4
  return [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!]
}

function near(actual: number[], expected: number[], tol = TOL): boolean {
  return actual.every((v, i) => Math.abs(v - expected[i]!) <= tol)
}

/** A source pixel of the character, as drawn: its box scales the 540 square; mirror flips x. */
function at(el: ResolvedElement, sx: number, sy: number): [number, number] {
  const s = el.box.w / CHARACTER.width
  const x = el.mirror ? CHARACTER.width - sx : sx
  return [el.box.x + x * s, el.box.y + sy * s]
}

const centre = (b: { x: number; y: number; w: number; h: number }) => [b.x + b.w / 2, b.y + b.h / 2]
/** A body point below the jacket, where the body colour shows. */
const BODY: [number, number] = [CHARACTER.body.x + CHARACTER.body.w / 2, 420]

/** The video frame number on screen, read from the bit boxes (0 when none is lit). */
function frameNumber(png: PNG, el: ResolvedElement): number {
  const b = CHARACTER.bits
  let n = 0
  for (let k = 0; k < b.count; k++) {
    const [x, y] = at(el, b.x0 + k * b.step + b.size / 2, b.y + b.size / 2)
    if (px(png, x, y).every((v) => v > 128)) n |= 1 << k
  }
  return n
}

beforeAll(async () => {
  ensureCharacterFixture(join(fixtures, 'media', 'gen'))
  execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
  mkdirSync(outDir, { recursive: true })
  mkdirSync(goldenDir, { recursive: true })
  session = await openSession({ projectDir: fixtures })
  resolved = resolveAtSize(validateScene(sceneJson), GOLDEN.width, GOLDEN.height)
  c1 = resolved.scenes[0]!.elements.find((e) => e.id === 'c1')!
  c2 = resolved.scenes[0]!.elements.find((e) => e.id === 'c2')!
  const r = await session.load(resolved)
  expect(r?.elements).toBe(3)
  expect(r?.assets).toBe(2)
})

afterAll(async () => {
  await session?.close()
})

describe('character.json golden frames', () => {
  for (const t of GOLDEN_TIMES) {
    it(`matches the golden frame at t = ${t}`, async () => {
      const png = await frameAt(t)
      const name = `character-t${String(t).replace('.', '_')}.png`
      const goldenFile = join(goldenDir, name)
      writeFileSync(join(outDir, name), PNG.sync.write(png))
      if (UPDATE || !existsSync(goldenFile)) {
        writeFileSync(goldenFile, PNG.sync.write(png))
        console.log(`golden written: ${goldenFile}`)
        return
      }
      const golden = PNG.sync.read(readFileSync(goldenFile))
      expect([png.width, png.height]).toEqual([golden.width, golden.height])
      const diff = new PNG({ width: png.width, height: png.height })
      const mismatched = pixelmatch(png.data, golden.data, diff.data, png.width, png.height, {
        threshold: PIXEL_THRESHOLD,
      })
      const ratio = mismatched / (png.width * png.height)
      if (ratio > MAX_DIFF_RATIO) writeFileSync(join(outDir, `diff-${name}`), PNG.sync.write(diff))
      expect(ratio, `${mismatched} pixels differ; diff in fixtures/out/golden`).toBeLessThanOrEqual(
        MAX_DIFF_RATIO,
      )
    })
  }
})

describe('action ranges and the loop wrap (spec 9.1)', () => {
  it('the resolver placed idle 0..2, wave 2..4 (one loop), talk 4..7', () => {
    expect(c1.sprite?.actions.map((a) => [a.name, a.from, a.to])).toEqual([
      ['idle', 0, 2],
      ['wave', 2, 4],
      ['talk', 4, 7],
    ])
  })

  it('the frame on screen is the source frame the sprite timeline names', async () => {
    expect(frameNumber(await frameAt(0), c1)).toBe(0)
    const idle = await frameAt(1)
    expect(frameNumber(idle, c1)).toBe(30)
    expect(near(px(idle, ...at(c1, ...BODY)), CHARACTER.colors.idle)).toBe(true)
    // talk: intro 4..4.5 is source 4..4.5 (frames 120..134), the loop starts at frame 135.
    expect(frameNumber(await frameAt(4), c1)).toBe(120)
    expect(frameNumber(await frameAt(4.5), c1)).toBe(135)
    const talk = await frameAt(5)
    expect(frameNumber(talk, c1)).toBe(150)
    expect(near(px(talk, ...at(c1, ...BODY)), CHARACTER.colors.talk)).toBe(true)
  })

  it('no seam frame at the loop wrap: the last loop frame, then the first loop frame again', async () => {
    expect(frameNumber(await frameAt(5.5 - FRAME), c1)).toBe(164)
    expect(frameNumber(await frameAt(5.5), c1)).toBe(135)
    expect(frameNumber(await frameAt(5.5 + FRAME), c1)).toBe(136)
    // A backward seek lands right too.
    expect(frameNumber(await frameAt(4.5 + FRAME), c1)).toBe(136)
  })

  it("an action's crop hides what lies outside it", async () => {
    const wave = await frameAt(2.5)
    expect(near(px(wave, ...at(c1, ...BODY)), CHARACTER.colors.wave)).toBe(true)
    // Source frame 75 has bit 0 set, but the wave crop stops above the bit boxes: background.
    expect(frameNumber(wave, c1)).toBe(0)
    const b = CHARACTER.bits
    expect(near(px(wave, ...at(c1, b.x0 + b.size / 2, b.y + b.size / 2)), BACKGROUND)).toBe(true)
    // The plain asset has no crop on wave; c2 only plays idle, so check c1 after the crop ends.
    expect(frameNumber(await frameAt(4), c1)).toBe(120)
  })
})

describe('tint, ground line and mirror', () => {
  it('the jacket takes the brand colour through the mask, and stays white without one', async () => {
    const png = await frameAt(1)
    const j = centre(CHARACTER.jacket)
    expect(c1.tint).toBe('#1F6FEB')
    expect(near(px(png, ...at(c1, j[0]!, j[1]!)), BRAND)).toBe(true)
    // c2 asks for coral but its asset has no mask: no tint, the jacket stays white.
    expect(c2.tint).toBeUndefined()
    expect(px(png, ...at(c2, j[0]!, j[1]!)).every((v) => v > 235)).toBe(true)
    // Outside the jacket the body colour is untouched by the tint.
    expect(near(px(png, ...at(c1, ...BODY)), CHARACTER.colors.idle)).toBe(true)
  })

  it('groundY puts the feet on the slot bottom; without it the source bottom sits there', async () => {
    const png = await frameAt(1)
    const left = resolved.slots['character-left']
    const right = resolved.slots['character-right']
    const bodyX = CHARACTER.body.x + CHARACTER.body.w / 2
    // c1: feet (source row 500) on the slot bottom, which in 16:9 is the frame's bottom edge,
    // so the body runs to the last row and the transparent rows under the feet are off-frame.
    const feet1 = at(c1, bodyX, CHARACTER.groundY)[1]
    expect(Math.abs(feet1 - (left.y + left.h))).toBeLessThanOrEqual(1)
    expect(left.y + left.h).toBe(GOLDEN.height)
    expect(near(px(png, at(c1, bodyX, 0)[0], feet1 - 3), CHARACTER.colors.idle)).toBe(true)
    expect(near(px(png, at(c1, bodyX, 0)[0], GOLDEN.height - 2), CHARACTER.colors.idle)).toBe(true)
    // c2: the box bottom is the slot bottom and the feet float 40 source rows above it.
    expect(Math.abs(c2.box.y + c2.box.h - (right.y + right.h))).toBeLessThanOrEqual(1)
    const feet2 = at(c2, bodyX, CHARACTER.groundY)[1]
    expect(right.y + right.h - feet2).toBeGreaterThan(20)
    expect(near(px(png, at(c2, bodyX, 0)[0], feet2 - 3), CHARACTER.colors.idle)).toBe(true)
    expect(near(px(png, at(c2, bodyX, 0)[0], feet2 + 3), BACKGROUND)).toBe(true)
  })

  it('a mirrored character faces the other way', async () => {
    const png = await frameAt(1)
    const nose = centre(CHARACTER.nose)
    expect(c1.mirror).toBe(false)
    expect(c2.mirror).toBe(true)
    // `at` already flips for a mirrored element: the nose is where the flip puts it...
    expect(near(px(png, ...at(c2, nose[0]!, nose[1]!)), CHARACTER.colors.nose)).toBe(true)
    // ...and the unflipped nose position on c2 shows background.
    const s = c2.box.w / CHARACTER.width
    expect(near(px(png, c2.box.x + nose[0]! * s, c2.box.y + nose[1]! * s), BACKGROUND)).toBe(true)
    expect(near(px(png, ...at(c1, nose[0]!, nose[1]!)), CHARACTER.colors.nose)).toBe(true)
  })
})

describe('forward decoding (WP 2.11)', () => {
  const kinds = () =>
    session.page.evaluate(() =>
      window.renderer
        .elements()
        .map((e) => e.frames)
        .filter(Boolean),
    )
  /** In order, a repeat, back, across keyframes, a loop wrap, and the last frame of the file. */
  const TIMES = [0, FRAME, 2 * FRAME, 2 * FRAME, 1.5, 0.5, 2.5, 5.5 - FRAME, 5.5, 4.5, 6.9]

  async function loadWith(mode: 'seek' | null, scene: ResolvedScene): Promise<void> {
    await session.page.evaluate((m) => {
      ;(globalThis as { __oratoFrames?: string | null }).__oratoFrames = m
    }, mode)
    // An equal scene is not loaded again, so each load gets its own length.
    const copy = structuredClone(scene)
    copy.scenes[0]!.id = `${copy.scenes[0]!.id}-${mode ?? 'decode'}`
    for (const e of copy.scenes[0]!.elements) e.sceneId = copy.scenes[0]!.id
    await session.load(copy)
  }

  it('gives the pictures a <video> seek gives, in any order', async () => {
    await loadWith('seek', resolved)
    expect(await kinds()).toEqual(['seek', 'seek'])
    const sought: PNG[] = []
    for (const t of TIMES) sought.push(await frameAt(t))
    await loadWith(null, resolved)
    expect(await kinds()).toEqual(['decode', 'decode'])
    for (const [i, t] of TIMES.entries()) {
      const png = await frameAt(t)
      let sum = 0
      let most = 0
      for (let k = 0; k < png.data.length; k++) {
        const d = Math.abs(png.data[k]! - sought[i]!.data[k]!)
        sum += d
        if (d > most) most = d
      }
      expect(sum / png.data.length, `mean difference at ${t}`).toBeLessThan(0.3)
      expect(most, `largest difference at ${t}`).toBeLessThanOrEqual(40)
    }
    expect(await kinds()).toEqual(['decode', 'decode'])
  })

  it('goes back to seeking when decoding fails part way', async () => {
    await loadWith('seek', resolved)
    const want = frameNumber(await frameAt(1), c1)
    await session.page.evaluate(() => {
      const w = globalThis as unknown as { __copyTo: unknown }
      w.__copyTo = VideoFrame.prototype.copyTo
      VideoFrame.prototype.copyTo = () => Promise.reject(new Error('broken for the test'))
    })
    try {
      await loadWith(null, resolved)
      expect(frameNumber(await frameAt(1), c1)).toBe(want)
      expect(await kinds()).toEqual(['seek', 'seek'])
    } finally {
      await session.page.evaluate(() => {
        const w = globalThis as unknown as { __copyTo: VideoFrame['copyTo'] }
        VideoFrame.prototype.copyTo = w.__copyTo
      })
    }
  })
})

describe('walking across the frame (WP 2.14)', () => {
  /** The synthetic wave as a walk, alone on screen, with or without a slide animation. */
  const walking = (action: object, animations: object[] = []) => {
    const copy = structuredClone(sceneJson)
    copy.assets[0].meta.actions.wave.travel = { intro: 60, loop: 240, exit: 60, stop: 0.5 }
    const el = copy.scenes[0].elements[1]
    copy.scenes[0].elements = [{ ...el, actions: [action], animations }]
    return resolveAtSize(validateScene(copy), GOLDEN.width, GOLDEN.height)
  }
  /** The middle of her body on screen, from the pixels of one row through it. */
  const bodyMiddle = (png: PNG, el: ResolvedElement): number | null => {
    const [, y] = at(el, 0, 420)
    const xs: number[] = []
    for (let x = 0; x < png.width; x++) if (!near(px(png, x, y), BACKGROUND, 24)) xs.push(x)
    return xs.length ? (xs[0]! + xs.at(-1)! + 1) / 2 : null
  }

  it.each(['left', 'right'] as const)('walks in from the %s to her place', async (from) => {
    const scene = walking({ name: 'wave', from })
    const el = scene.scenes[0]!.elements[0]!
    await session.load(scene)
    const home = el.box.x + ((CHARACTER.body.x + CHARACTER.body.w / 2) / 540) * el.box.w
    const walked = el.sprite!.actions[0]!
    expect(bodyMiddle(await frameAt(0), el)).toBeNull()
    for (const back of [0.9, 0.6, 0.3]) {
      const t = walked.to - back
      const { shift, dir } = spriteFrameAt(el.sprite!, t)!.walk!
      // facing the way she walks: a body off the middle of the drawing is mirrored with it
      const off = home - (el.box.x + el.box.w / 2)
      const want = el.box.x + el.box.w / 2 + dir * off + (shift / 540) * el.box.w
      expect(bodyMiddle(await frameAt(t), el), `at ${t}`).toBeCloseTo(want, -0.5)
    }
    expect(bodyMiddle(await frameAt(walked.to + 0.2), el)).toBeCloseTo(home, -0.5)
    // back in time she is outside again: the place does not add up from seek to seek
    expect(bodyMiddle(await frameAt(0), el)).toBeNull()
  })

  it('adds the walk to an animation instead of replacing it', async () => {
    const slide = [{ type: 'in', preset: 'slide-left', duration: 1 }]
    const at05 = async (a: object[]) => {
      const scene = walking({ name: 'wave', to: 'right' }, a)
      await session.load(scene)
      return bodyMiddle(await frameAt(0.8), scene.scenes[0]!.elements[0]!)!
    }
    const plain = await at05([])
    expect(await at05([])).toBe(plain)
    expect(await at05(slide)).toBeLessThan(plain + 1)
  })
})

describe('seek cost (recorded in docs/04)', () => {
  async function msPerFrame(scene: ResolvedScene): Promise<number> {
    await session.load(scene)
    await session.page.evaluate((t) => window.renderer.seek(t), 4)
    const frames = 30
    const t0 = performance.now()
    for (let i = 1; i <= frames; i++) {
      await session.page.evaluate((t) => window.renderer.seek(t), 4 + i * FRAME)
    }
    return (performance.now() - t0) / frames
  }

  it('prints the per-frame seek cost with the mask and without it', async () => {
    const withMask = await msPerFrame(resolved)
    const plain = structuredClone(sceneJson)
    delete plain.assets[0].meta.tint
    const noMask = await msPerFrame(
      resolveAtSize(validateScene(plain), GOLDEN.width, GOLDEN.height),
    )
    const line = `character seek: ${withMask.toFixed(1)} ms/frame with a mask (two characters, one masked), ${noMask.toFixed(1)} ms/frame without`
    console.log(line)
    writeFileSync(
      join(fixtures, 'out', 'character-seek.json'),
      JSON.stringify({ withMask, noMask, line }, null, 2),
    )
    expect(withMask).toBeGreaterThan(0)
    expect(noMask).toBeGreaterThan(0)
  })
})
