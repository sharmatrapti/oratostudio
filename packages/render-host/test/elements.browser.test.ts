// WP 1.1 proof: golden frames of fixtures/scenes/elements.json at four times (pixelmatch), an
// alpha WebM over a coloured background, and frame accuracy of video decode: a 10 s clip with
// the frame number burnt in as bit boxes shows counter n at frame n for all 300 frames. The
// decode speed printed here is recorded in docs/04. Needs Chrome and ffmpeg (for the clips).
// Lives in render-host because the asset server (Range requests for video) is needed.
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import { resolveScene, validateScene, type ResolvedScene } from '@oratostudio/scene-schema'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ALPHABOX, COUNTER, ensureGeneratedClips } from '../../../scripts/fixture-clips.mjs'
import { resolveAtSize } from '../src/renderVideo.js'
import { openSession, type RenderSession } from '../src/session.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const fixtures = join(repoRoot, 'fixtures')
const goldenDir = join(fixtures, 'golden')
const outDir = join(fixtures, 'out', 'golden')
const UPDATE = process.env.UPDATE_GOLDEN === '1'

/** Golden frames are compared at this size to keep the PNGs small in git. */
const GOLDEN = { width: 960, height: 540 }
const GOLDEN_TIMES = [1, 2.75, 3.5, 5.5]
/** pixelmatch per-pixel threshold and the share of pixels allowed to differ (antialiasing). */
const PIXEL_THRESHOLD = 0.1
const MAX_DIFF_RATIO = 0.002

let session: RenderSession
const elementsScene = validateScene(
  JSON.parse(readFileSync(join(fixtures, 'scenes', 'elements.json'), 'utf8')),
)

async function frameAt(t: number): Promise<PNG> {
  const b64 = await session.page.evaluate(async (time) => {
    await window.renderer.seek(time)
    return window.renderer.captureBase64()
  }, t)
  return PNG.sync.read(Buffer.from(b64, 'base64'))
}

function px(png: PNG, x: number, y: number): [number, number, number, number] {
  const i = (Math.round(y) * png.width + Math.round(x)) * 4
  return [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!, png.data[i + 3]!]
}

beforeAll(async () => {
  ensureGeneratedClips(join(fixtures, 'media', 'gen'))
  execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
  mkdirSync(outDir, { recursive: true })
  mkdirSync(goldenDir, { recursive: true })
  session = await openSession({ projectDir: fixtures })
})

afterAll(async () => {
  await session?.close()
})

describe('elements.json', () => {
  it('loads every drawn element, the pictures and the font', async () => {
    const r = await session.load(resolveAtSize(elementsScene, GOLDEN.width, GOLDEN.height))
    expect(r).not.toBeNull()
    expect(r!.fonts).toContain('Inter')
    // bg1, v1, sh1, t1, logo1, alpha1, t2 are drawn; a1 (audio) is not.
    expect(r!.elements).toBe(7)
    // bg1, logo1, v1, alpha1 are pictures.
    expect(r!.assets).toBe(4)
  })

  for (const t of GOLDEN_TIMES) {
    it(`matches the golden frame at t = ${t}`, async () => {
      const png = await frameAt(t)
      const name = `elements-t${String(t).replace('.', '_')}.png`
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
      if (ratio > MAX_DIFF_RATIO) {
        writeFileSync(join(outDir, `diff-${name}`), PNG.sync.write(diff))
      }
      expect(ratio, `${mismatched} pixels differ; diff in fixtures/out/golden`).toBeLessThanOrEqual(
        MAX_DIFF_RATIO,
      )
    })
  }

  it('alpha WebM over a coloured background shows the colour through the transparent part', async () => {
    const resolved = resolveScene(elementsScene)
    await session.load(resolved)
    const png = await frameAt(3.5)
    const alpha = resolved.scenes[1]!.elements.find((e) => e.id === 'alpha1')!
    // The resolver sized the box by contain; the page did the same with the real clip size.
    const s = Math.min(alpha.box.w / ALPHABOX.width, alpha.box.h / ALPHABOX.height)
    const ox = alpha.box.x + (alpha.box.w - ALPHABOX.width * s) / 2
    const oy = alpha.box.y + (alpha.box.h - ALPHABOX.height * s) / 2
    const b = ALPHABOX.box
    const inRed = px(png, ox + (b.x + b.w / 2) * s, oy + (b.y + b.h / 2) * s)
    const inClear = px(png, ox + (b.x / 2) * s, oy + (b.y / 2) * s)
    expect(inRed[0]).toBeGreaterThan(200)
    expect(inRed[1]).toBeLessThan(60)
    expect(inRed[2]).toBeLessThan(60)
    // brand #1F6FEB shows through the transparent part of the clip.
    expect(inClear.slice(0, 3)).toEqual([0x1f, 0x6f, 0xeb])
    // And the scene background is brand too, outside the clip.
    expect(px(png, 10, 10).slice(0, 3)).toEqual([0x1f, 0x6f, 0xeb])
  })
})

describe('video frame accuracy (spec 07, section 7)', () => {
  const c = COUNTER
  const points = Array.from({ length: c.bits }, (_, k) => [
    c.boxX0 + k * c.boxStep + c.boxSize / 2,
    c.boxY + c.boxSize / 2,
  ])
  const counterScene: ResolvedScene = resolveScene(
    validateScene({
      version: 1,
      settings: { aspect: '16:9' },
      assets: [
        {
          id: 'counter',
          kind: 'video',
          src: 'media/gen/counter.mp4',
          meta: { width: c.width, height: c.height, duration: c.seconds },
        },
      ],
      scenes: [
        {
          id: 's1',
          duration: c.seconds,
          elements: [
            {
              id: 'v1',
              type: 'video',
              asset: 'counter',
              timeline: { start: 0, duration: 'until end' },
              placement: { slot: 'full-bleed', fit: 'cover' },
            },
          ],
        },
      ],
    }),
  )

  /** seek(t) in the page and read the frame number back from the bit boxes. */
  async function counterAt(t: number): Promise<number> {
    return session.page.evaluate(
      async ([time, pts]) => {
        await window.renderer.seek(time)
        const ctx = (document.getElementById('stage') as HTMLCanvasElement).getContext('2d')!
        let n = 0
        pts.forEach(([x, y], k) => {
          if (ctx.getImageData(x!, y!, 1, 1).data[0]! > 128) n |= 1 << k
        })
        return n
      },
      [t, points] as const,
    )
  }

  it('shows counter n at frame n for all 300 frames of a 10 s 1080p30 clip', async () => {
    await session.load(counterScene)
    const frames = c.seconds * c.fps
    const wrong: Array<[number, number]> = []
    const t0 = performance.now()
    for (let n = 0; n < frames; n++) {
      const got = await counterAt(n / c.fps)
      if (got !== n) wrong.push([n, got])
    }
    const ms = performance.now() - t0
    console.log(
      `video decode: ${frames} frames of 1080p30 in ${Math.round(ms)} ms ` +
        `(${Math.round((frames / ms) * 1000)} fps, ${(c.seconds / (ms / 1000)).toFixed(2)}x real time), ` +
        `${wrong.length} wrong`,
    )
    expect(wrong, 'frames showing the wrong counter [frame, shown]').toEqual([])
  }, 600_000)

  it('a backward jump and a scene cut land on the right frame', async () => {
    await session.load(counterScene)
    expect(await counterAt(5)).toBe(150)
    expect(await counterAt(1)).toBe(30)
    expect(await counterAt(9.9)).toBe(297)
    expect(await counterAt(0)).toBe(0)
  })
})
