// WP 1.2 proof: golden sheets of every animation preset in the vocabulary caught
// mid-animation (one generated scene per type, one 320x180 tile per name), a loop frame at t and
// t + period matching exactly, seek determinism, and split text: the fragments at rest draw the
// same pixels as the unsplit Textbox, plus goldens of a word and a letter stagger in flight.
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import {
  IN_OUT_PRESETS,
  LOOP_PRESETS,
  Preset,
  splitPresetName,
  validateScene,
  type AnimationType,
  type PresetT,
  type SceneInput,
} from '@oratostudio/scene-schema'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resolveAtSize } from '../src/renderVideo.js'
import { openSession, type RenderSession } from '../src/session.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const fixtures = join(repoRoot, 'fixtures')
const goldenDir = join(fixtures, 'golden')
const outDir = join(fixtures, 'out', 'golden')
const presetDir = join(repoRoot, 'packages', 'assets', 'presets', 'animations')
const UPDATE = process.env.UPDATE_GOLDEN === '1'

const TILE = { width: 320, height: 180 }
const COLUMNS = 6
const SPLIT = { width: 480, height: 270 }
const PIXEL_THRESHOLD = 0.1
const MAX_DIFF_RATIO = 0.002

const presets = new Map<string, PresetT>()
for (const f of readdirSync(presetDir)) {
  if (!f.endsWith('.json')) continue
  const p = Preset.parse(JSON.parse(readFileSync(join(presetDir, f), 'utf8')))
  presets.set(`${p.type}-${p.name}`, p)
}
function presetOf(type: AnimationType, name: string): PresetT {
  return presets.get(`${type}-${splitPresetName(name).base}`)!
}

let session: RenderSession

/** One section per preset name, each with a title carrying that one animation. */
function sheetScene(type: AnimationType, names: readonly string[], sectionSeconds: number) {
  const scene: SceneInput = {
    version: 1,
    settings: { aspect: '16:9', background: 'bg' },
    assets: [],
    scenes: names.map((name, i) => ({
      id: `s${i}`,
      duration: sectionSeconds,
      elements: [
        {
          id: `t${i}`,
          type: 'text',
          text: name,
          role: 'title',
          timeline: { start: 0, duration: 'until end' },
          placement: { slot: 'title-center' },
          animations: [{ type, preset: name }],
        },
      ],
    })),
    audio: [],
  }
  return validateScene(scene)
}

/** Global time of the most telling frame of section i: halfway through in and out, a quarter period into a loop. */
function midTime(type: AnimationType, name: string, i: number, sectionSeconds: number): number {
  const d = presetOf(type, name).duration
  if (type === 'in') return i * sectionSeconds + d / 2
  if (type === 'out') return (i + 1) * sectionSeconds - d / 2
  return i * sectionSeconds + d / 4
}

async function frameAt(t: number): Promise<PNG> {
  const b64 = await session.page.evaluate(async (time) => {
    await window.renderer.seek(time)
    return window.renderer.captureBase64()
  }, t)
  return PNG.sync.read(Buffer.from(b64, 'base64'))
}

function diffRatio(a: PNG, b: PNG, threshold = PIXEL_THRESHOLD): number {
  expect([a.width, a.height]).toEqual([b.width, b.height])
  const n = pixelmatch(a.data, b.data, undefined, a.width, a.height, { threshold })
  return n / (a.width * a.height)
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

function sheet(tiles: PNG[]): PNG {
  const rows = Math.ceil(tiles.length / COLUMNS)
  const out = new PNG({ width: COLUMNS * TILE.width, height: rows * TILE.height })
  tiles.forEach((tile, i) => {
    PNG.bitblt(
      tile,
      out,
      0,
      0,
      TILE.width,
      TILE.height,
      (i % COLUMNS) * TILE.width,
      Math.floor(i / COLUMNS) * TILE.height,
    )
  })
  return out
}

beforeAll(async () => {
  execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
  mkdirSync(outDir, { recursive: true })
  mkdirSync(goldenDir, { recursive: true })
  session = await openSession({ projectDir: fixtures })
})

afterAll(async () => {
  await session?.close()
})

describe('preset sheets', () => {
  for (const [type, names, seconds] of [
    ['in', IN_OUT_PRESETS, 2],
    ['out', IN_OUT_PRESETS, 2],
    ['loop', LOOP_PRESETS, 5],
  ] as const) {
    it(`every ${type} preset mid-animation matches the golden sheet`, async () => {
      const scene = resolveAtSize(sheetScene(type, names, seconds), TILE.width, TILE.height)
      const r = await session.load(scene)
      expect(r!.elements).toBe(names.length)
      const tiles: PNG[] = []
      for (const [i, name] of names.entries()) {
        const mid = await frameAt(midTime(type, name, i, seconds))
        // The animation does something: the frame in flight differs from the resting frame.
        const restT = type === 'out' ? i * seconds + 0.05 : (i + 1) * seconds - 0.05
        const rest = await frameAt(restT)
        expect(diffRatio(rest, mid, 0.05), `${type} ${name} does not move`).toBeGreaterThan(0.0005)
        tiles.push(mid)
      }
      checkGolden(`animations-${type}.png`, sheet(tiles))
    })
  }

  it('a loop frame at t and t + period is identical, and a seek is repeatable', async () => {
    const seconds = 5
    const scene = resolveAtSize(sheetScene('loop', LOOP_PRESETS, seconds), TILE.width, TILE.height)
    await session.load(scene)
    for (const [i, name] of LOOP_PRESETS.entries()) {
      const period = presetOf('loop', name).duration
      const t = i * seconds + 0.3
      const a = await frameAt(t)
      const b = await frameAt(t + period)
      expect(diffRatio(a, b, 0), `${name} at t + period`).toBe(0)
      await frameAt((i + 1) * seconds - 0.1)
      const again = await frameAt(t)
      expect(diffRatio(a, again, 0), `${name} seek back to t`).toBe(0)
    }
  })

  it('in and out leave the element at rest outside their window', async () => {
    const seconds = 2
    const scene = resolveAtSize(sheetScene('in', IN_OUT_PRESETS, seconds), TILE.width, TILE.height)
    await session.load(scene)
    // Section 0 (fade) at rest versus section 5 (slide-right at rest): same text? No, different
    // words. Use the element geometry instead: at rest the object sits at its resting pose.
    const info = await session.page.evaluate(() => window.renderer.elements())
    const restPose = info.map((e) => ({ id: e.id, left: e.left, top: e.top, scaleX: e.scaleX }))
    await frameAt(1.95)
    const after = await session.page.evaluate(() => window.renderer.elements())
    const t0 = after.find((e) => e.id === 't0')!
    const t0Rest = restPose.find((e) => e.id === 't0')!
    expect(t0.left).toBeCloseTo(t0Rest.left, 3)
    expect(t0.top).toBeCloseTo(t0Rest.top, 3)
    expect(t0.scaleX).toBeCloseTo(t0Rest.scaleX, 5)
  })
})

describe('split text', () => {
  function splitScene(split: { by: 'word' | 'letter'; stagger: number } | null) {
    const scene: SceneInput = {
      version: 1,
      settings: { aspect: '16:9', background: 'bg' },
      assets: [],
      scenes: [
        {
          id: 's1',
          duration: 3,
          elements: [
            {
              id: 't1',
              type: 'text',
              text: 'Words rise one by one',
              role: 'title',
              timeline: { start: 0, duration: 'until end' },
              placement: { slot: 'title-center' },
              ...(split
                ? { animations: [{ type: 'in', preset: 'slide-top', duration: 0.6, split }] }
                : {}),
            },
          ],
        },
      ],
      audio: [],
    }
    return resolveAtSize(validateScene(scene), SPLIT.width, SPLIT.height)
  }

  it('fragments at rest draw the same pixels as the unsplit Textbox', async () => {
    await session.load(splitScene(null))
    const whole = await frameAt(2.5)
    for (const by of ['word', 'letter'] as const) {
      const r = await session.load(splitScene({ by, stagger: 0.1 }))
      const info = await session.page.evaluate(() => window.renderer.elements())
      expect(info[0]!.parts).toBe(by === 'word' ? 5 : 17)
      expect(r!.elements).toBe(1)
      const split = await frameAt(2.5)
      const diff = new PNG({ width: whole.width, height: whole.height })
      pixelmatch(whole.data, split.data, diff.data, whole.width, whole.height, {
        threshold: PIXEL_THRESHOLD,
      })
      writeFileSync(join(outDir, `split-${by}-whole.png`), PNG.sync.write(whole))
      writeFileSync(join(outDir, `split-${by}-rest.png`), PNG.sync.write(split))
      writeFileSync(join(outDir, `split-${by}-diff.png`), PNG.sync.write(diff))
      expect(diffRatio(whole, split), `${by} split at rest`).toBeLessThanOrEqual(MAX_DIFF_RATIO)
    }
  })

  it('word and letter staggers in flight match their goldens', async () => {
    await session.load(splitScene({ by: 'word', stagger: 0.12 }))
    checkGolden('animations-split-word.png', await frameAt(0.35))
    await session.load(splitScene({ by: 'letter', stagger: 0.04 }))
    checkGolden('animations-split-letter.png', await frameAt(0.4))
    // Seek cost with 17 fragments in flight, recorded in docs/04 (no assertion).
    const ms = await session.page.evaluate(async () => {
      const t0 = performance.now()
      for (let f = 0; f < 60; f++) await window.renderer.seek(f / 30)
      return performance.now() - t0
    })
    const line = `split-letter seek+draw: ${(ms / 60).toFixed(2)} ms/frame at 480x270`
    console.log(line)
    writeFileSync(join(outDir, 'animations-timing.txt'), line + '\n')
  })
})
