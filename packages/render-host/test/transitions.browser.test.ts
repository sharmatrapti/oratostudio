// WP 1.3 proof: golden frames at 25, 50 and 75% of a `crosszoom` (WebGL) and a `fade` (2D)
// on the hardware WebGL path; the crossfade and the four wipes drawn by WebGL and by the 2D
// fallback agree; frames outside the window are the scenes alone; a draft render through the
// encode ladder carries `warnings: []` on hardware WebGL; on SwiftShader the page picks the
// 2D equivalents, warns for `crosszoom`, and every frame renders without error (spec 11).
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import { validateScene, type SceneInput, type TransitionName } from '@oratostudio/scene-schema'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runProbe } from '../src/probe.js'
import { renderVideo, resolveAtSize } from '../src/renderVideo.js'
import { openSession, type RenderSession } from '../src/session.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const fixtures = join(repoRoot, 'fixtures')
const goldenDir = join(fixtures, 'golden')
const outDir = join(fixtures, 'out', 'golden')
const UPDATE = process.env.UPDATE_GOLDEN === '1'

const SIZE = { width: 480, height: 270 }
const PIXEL_THRESHOLD = 0.1
const MAX_DIFF_RATIO = 0.002
/** GL and 2D paths sample differently at the wipe edge and in 8-bit blending. */
const PATHS_MAX_DIFF = 0.01
/** s2 starts at 1 s (2 s scene minus the 1 s overlap): the window is [1, 2). */
const WINDOW_START = 1
const WINDOW = 1

let session: RenderSession

function twoScenes(transition: TransitionName) {
  const scene: SceneInput = {
    version: 1,
    settings: { aspect: '16:9', background: 'bg' },
    assets: [
      {
        id: 'background',
        kind: 'image',
        src: 'media/background.png',
        meta: { width: 1920, height: 1080 },
      },
    ],
    scenes: [
      {
        id: 's1',
        duration: 2,
        background: 'brand',
        elements: [
          {
            id: 'sh1',
            type: 'shape',
            shape: 'rounded',
            fill: 'accent',
            timeline: { start: 0, duration: 'until end' },
            placement: { slot: 'split-left' },
          },
          {
            id: 't1',
            type: 'text',
            text: 'One',
            role: 'title',
            color: 'white',
            timeline: { start: 0, duration: 'until end' },
            placement: { slot: 'title-top' },
          },
        ],
      },
      {
        id: 's2',
        duration: 2,
        transitionIn: { name: transition, duration: WINDOW },
        elements: [
          {
            id: 'bg2',
            type: 'image',
            asset: 'background',
            timeline: { start: 0, duration: 'until end' },
            placement: { slot: 'full-bleed', fit: 'cover' },
          },
          {
            id: 't2',
            type: 'text',
            text: 'Two',
            role: 'title',
            color: 'white',
            timeline: { start: 0, duration: 'until end' },
            placement: { slot: 'title-center' },
          },
        ],
      },
    ],
    audio: [],
  }
  return validateScene(scene)
}

async function frameAt(s: RenderSession, t: number): Promise<PNG> {
  const b64 = await s.page.evaluate(async (time) => {
    await window.renderer.seek(time)
    return window.renderer.captureBase64()
  }, t)
  return PNG.sync.read(Buffer.from(b64, 'base64'))
}

function diffRatio(a: PNG, b: PNG, threshold = PIXEL_THRESHOLD): number {
  expect([a.width, a.height]).toEqual([b.width, b.height])
  return (
    pixelmatch(a.data, b.data, undefined, a.width, a.height, { threshold }) / (a.width * a.height)
  )
}

function px(png: PNG, x: number, y: number): number[] {
  const i = (Math.round(y) * png.width + Math.round(x)) * 4
  return [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!]
}

function sameColour(a: number[], b: number[], tol = 6): boolean {
  return a.every((v, i) => Math.abs(v - b[i]!) <= tol)
}

function strip(frames: PNG[]): PNG {
  const out = new PNG({ width: SIZE.width * frames.length, height: SIZE.height })
  frames.forEach((f, i) => PNG.bitblt(f, out, 0, 0, SIZE.width, SIZE.height, i * SIZE.width, 0))
  return out
}

function checkGolden(name: string, png: PNG): void {
  const goldenFile = join(goldenDir, name)
  writeFileSync(join(outDir, name), PNG.sync.write(png))
  if (UPDATE || !existsSync(goldenFile)) {
    writeFileSync(goldenFile, PNG.sync.write(png))
    console.log(`golden written: ${goldenFile}`)
    return
  }
  const golden = PNG.sync.read(readFileSync(goldenFile))
  expect(diffRatio(golden, png), `${name} differs from its golden`).toBeLessThanOrEqual(
    MAX_DIFF_RATIO,
  )
}

const load = (s: RenderSession, name: TransitionName, transitions: 'auto' | 'prefer-2d' = 'auto') =>
  s.load(resolveAtSize(twoScenes(name), SIZE.width, SIZE.height), {
    force: true,
    page: { transitions },
  })

beforeAll(async () => {
  execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
  mkdirSync(outDir, { recursive: true })
  mkdirSync(goldenDir, { recursive: true })
  session = await openSession({ projectDir: fixtures })
})

afterAll(async () => {
  await session?.close()
})

describe('hardware WebGL', () => {
  it('runs on a hardware WebGL renderer (goldens are set on this path)', () => {
    expect(session.webglRenderer).not.toMatch(/swiftshader|software|llvmpipe/i)
  })

  for (const [name, path] of [
    ['crosszoom', 'gl'],
    ['fade', '2d'],
  ] as const) {
    it(`${name} at 25, 50 and 75% matches its goldens`, async () => {
      const r = await load(session, name)
      expect(r!.transitions).toEqual([{ sceneId: 's2', name, path }])
      expect(r!.warnings).toEqual([])
      const frames: PNG[] = []
      for (const p of [0.25, 0.5, 0.75])
        frames.push(await frameAt(session, WINDOW_START + p * WINDOW))
      // The three frames are all different moments of the effect.
      expect(diffRatio(frames[0]!, frames[1]!)).toBeGreaterThan(0.01)
      expect(diffRatio(frames[1]!, frames[2]!)).toBeGreaterThan(0.01)
      checkGolden(`transition-${name}.png`, strip(frames))
    })
  }

  it('outside the window each scene is drawn alone', async () => {
    await load(session, 'crosszoom')
    const before = await frameAt(session, WINDOW_START - 0.05)
    const after = await frameAt(session, WINDOW_START + WINDOW)
    const start = await frameAt(session, WINDOW_START)
    await load(session, 'cut')
    // A cut switches at mid-window: just before it the outgoing scene, just after the incoming.
    expect(diffRatio(before, await frameAt(session, WINDOW_START + 0.45))).toBeLessThanOrEqual(
      MAX_DIFF_RATIO,
    )
    expect(diffRatio(after, await frameAt(session, WINDOW_START + 0.55))).toBeLessThanOrEqual(
      MAX_DIFF_RATIO,
    )
    // crosszoom at progress 0 is the outgoing scene, untouched.
    expect(diffRatio(before, start)).toBeLessThanOrEqual(MAX_DIFF_RATIO)
  })

  for (const name of ['crossfade', 'wipe-left', 'wipe-right', 'wipe-up', 'wipe-down'] as const) {
    it(`${name}: WebGL and the 2D fallback draw the same frames`, async () => {
      for (const p of [0.3, 0.5, 0.8]) {
        const t = WINDOW_START + p * WINDOW
        const r = await load(session, name, 'auto')
        expect(r!.transitions[0]!.path).toBe('gl')
        const gl = await frameAt(session, t)
        const r2 = await load(session, name, 'prefer-2d')
        expect(r2!.transitions[0]!.path).toBe('2d')
        const twoD = await frameAt(session, t)
        if (p === 0.5) {
          writeFileSync(join(outDir, `transition-${name}-gl.png`), PNG.sync.write(gl))
          writeFileSync(join(outDir, `transition-${name}-2d.png`), PNG.sync.write(twoD))
        }
        expect(diffRatio(gl, twoD), `${name} at ${p}`).toBeLessThanOrEqual(PATHS_MAX_DIFF)
      }
    })
  }

  it('wipes uncover the side they are named for', async () => {
    await load(session, 'crosszoom')
    const from = await frameAt(session, WINDOW_START - 0.05)
    const to = await frameAt(session, WINDOW_START + WINDOW)
    const t = WINDOW_START + 0.5 * WINDOW
    const { width: w, height: h } = SIZE
    // Sample points away from text: the incoming side shows `to`, the other side `from`.
    const cases: [TransitionName, [number, number], [number, number]][] = [
      ['wipe-left', [w * 0.9, h * 0.9], [w * 0.1, h * 0.9]],
      ['wipe-right', [w * 0.1, h * 0.9], [w * 0.9, h * 0.9]],
      ['wipe-up', [w * 0.9, h * 0.9], [w * 0.9, h * 0.1]],
      ['wipe-down', [w * 0.9, h * 0.1], [w * 0.9, h * 0.9]],
    ]
    for (const [name, incoming, outgoing] of cases) {
      await load(session, name)
      const f = await frameAt(session, t)
      expect(sameColour(px(f, ...incoming), px(to, ...incoming)), `${name} incoming side`).toBe(
        true,
      )
      expect(sameColour(px(f, ...outgoing), px(from, ...outgoing)), `${name} outgoing side`).toBe(
        true,
      )
    }
  })

  it('a draft render with a WebGL transition carries no warnings', async () => {
    const probe = await runProbe(session)
    const out = join(fixtures, 'out', 'transitions', 'crosszoom-draft.mp4')
    const result = await renderVideo(session, {
      scene: twoScenes('crosszoom'),
      out,
      quality: 'draft',
      probe,
    })
    expect(result.warnings).toEqual([])
    expect(result.frames).toBe(Math.round(3 * result.fps))
    expect(existsSync(out)).toBe(true)
  })
})

describe('software WebGL (SwiftShader)', () => {
  let soft: RenderSession

  beforeAll(async () => {
    soft = await openSession({
      projectDir: fixtures,
      mode: 'headless',
      chromeArgs: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    })
  })

  afterAll(async () => {
    await soft?.close()
  })

  it('picks 2D equivalents, warns for crosszoom, and renders every frame', async () => {
    console.log(`software session WebGL: ${soft.webglRenderer}`)
    expect(soft.webglRenderer).toMatch(/swiftshader/i)

    const fade = await load(soft, 'crossfade')
    expect(fade!.transitions[0]!.path).toBe('2d')
    expect(fade!.warnings).toEqual([])

    const zoom = await load(soft, 'crosszoom')
    expect(zoom!.transitions[0]!.path).toBe('gl')
    expect(zoom!.warnings).toHaveLength(1)
    expect(zoom!.warnings[0]).toMatch(/software WebGL/)

    const before = await frameAt(soft, WINDOW_START - 0.05)
    for (const p of [0.25, 0.5, 0.75]) {
      const f = await frameAt(soft, WINDOW_START + p * WINDOW)
      expect(f.width).toBe(SIZE.width)
      // Something was drawn and it is not just the outgoing scene.
      expect(diffRatio(before, f)).toBeGreaterThan(0.01)
    }
  })
})
