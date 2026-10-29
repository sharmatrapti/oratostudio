// WP 1.0 proof for the page: a resolved scene with a title loads in Chrome with the bundled
// Inter font, the text lands inside the title-center slot and only there, and it is gone
// outside its time window.
import { execSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { PNG } from 'pngjs'
import { resolveScene, validateScene, type ResolvedScene } from '@oratostudio/scene-schema'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const bundle = join(pkgDir, 'dist', 'index.html')
const assetsDir = join(pkgDir, '..', 'assets')
const BASE_URL = 'http://assets.test'

// Same flags as the render host (D6, spec 8.1).
const CHROME_ARGS = [
  '--use-angle=d3d11',
  '--ignore-gpu-blocklist',
  '--enable-gpu-rasterization',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--autoplay-policy=no-user-gesture-required',
]

const BACKGROUND = [0x0b, 0x10, 0x21]
const START = 0.5
const END = 2.5

const scene: ResolvedScene = resolveScene(
  validateScene({
    version: 1,
    settings: { aspect: '16:9', background: '#0B1021' },
    scenes: [
      {
        id: 's1',
        duration: 4,
        elements: [
          {
            id: 't1',
            type: 'text',
            text: 'Hello',
            role: 'title',
            color: 'white',
            timeline: { start: START, duration: END - START },
            placement: { slot: 'title-center' },
          },
        ],
      },
    ],
  }),
)
const slot = scene.slots['title-center']

function pixel(png: PNG, x: number, y: number): number[] {
  const i = (y * png.width + x) * 4
  return [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!]
}

/** Every pixel brighter than 200 on all channels (the white title), as [x, y]. */
function brightPixels(png: PNG): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const i = (y * png.width + x) * 4
      if (png.data[i]! > 200 && png.data[i + 1]! > 200 && png.data[i + 2]! > 200) out.push([x, y])
    }
  }
  return out
}

let browser: Browser
let page: Page

async function frameAt(t: number): Promise<PNG> {
  const b64 = await page.evaluate(async (time) => {
    await window.renderer.seek(time)
    return window.renderer.captureBase64()
  }, t)
  return PNG.sync.read(Buffer.from(b64, 'base64'))
}

beforeAll(async () => {
  execSync('pnpm build', { cwd: pkgDir, stdio: 'ignore' })
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: CHROME_ARGS })
  page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  // Serve packages/assets under BASE_URL/assets/ without a server: Playwright answers the fetch.
  await page.route(`${BASE_URL}/assets/**`, async (route) => {
    const rel = new URL(route.request().url()).pathname.replace(/^\/assets\//, '')
    await route.fulfill({
      path: join(assetsDir, ...rel.split('/')),
      headers: { 'Access-Control-Allow-Origin': '*' },
    })
  })
  await page.goto(pathToFileURL(bundle).href)
  await page.waitForFunction(() => typeof window.renderer !== 'undefined')
})

afterAll(async () => {
  await browser?.close()
})

describe('render page (WP 1.0: text element)', () => {
  it('builds to one HTML file under 1 MB', () => {
    expect(existsSync(bundle)).toBe(true)
    expect(statSync(bundle).size).toBeLessThan(1_000_000)
  })

  it('load() brings in Inter and creates one object for the text', async () => {
    const result = await page.evaluate(([s, base]) => window.renderer.load(s, base), [
      scene,
      BASE_URL,
    ] as const)
    expect(result.fonts).toEqual(['Inter'])
    expect(result.elements).toBe(1)
    const fontReady = await page.evaluate(() => document.fonts.check('700 96px Inter'))
    expect(fontReady).toBe(true)
    const size = await page.evaluate(() => window.renderer.size)
    expect(size).toEqual({ width: 1920, height: 1080 })
    expect(await page.evaluate(() => window.renderer.duration)).toBe(4)
  })

  it('at t = 1 the title is drawn inside the title-center slot and nowhere else', async () => {
    const png = await frameAt(1)
    expect(pixel(png, 20, 20)).toEqual(BACKGROUND)
    const bright = brightPixels(png)
    expect(bright.length).toBeGreaterThan(500)
    const margin = 2
    for (const [x, y] of bright) {
      expect(x).toBeGreaterThanOrEqual(slot.x - margin)
      expect(x).toBeLessThanOrEqual(slot.x + slot.w + margin)
      expect(y).toBeGreaterThanOrEqual(slot.y - margin)
      expect(y).toBeLessThanOrEqual(slot.y + slot.h + margin)
    }
    // Centred: the bright pixels' middle sits near the slot's horizontal centre.
    const xs = bright.map((p) => p[0])
    const mid = (Math.min(...xs) + Math.max(...xs)) / 2
    expect(Math.abs(mid - (slot.x + slot.w / 2))).toBeLessThan(slot.w * 0.05)
  })

  it('before its start and after its end the title is not drawn', async () => {
    expect(brightPixels(await frameAt(0)).length).toBe(0)
    expect(brightPixels(await frameAt(3)).length).toBe(0)
  })

  it('capture("rgba") is width*height*4 bytes', async () => {
    const len = await page.evaluate(async () => (await window.renderer.capture('rgba')).byteLength)
    expect(len).toBe(1920 * 1080 * 4)
  })

  it('probe() reports the GPU and encoder state (printed, not asserted)', async () => {
    const result = await page.evaluate(() => window.renderer.probe())
    console.log('probe (file://, headless):', JSON.stringify(result, null, 2))
    expect(result.webgl).not.toBeNull()
    expect(result.drawLoop.frames).toBe(60)
    expect(result.videoEncoder.available).toBe(true)
  })
})
