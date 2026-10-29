// WP 0.3 proof: the single-file build loads in Chrome, seek(1.5) + capture('png') shows the
// rectangle where GSAP put it and the background where it started.
import { execSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const bundle = join(pkgDir, 'dist', 'index.html')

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

// Expected geometry, mirrored from src/main.ts.
const RECT_X_FROM = 120
const RECT_X_TO = 1560
const RECT_Y = 420
const RECT_SIZE = 240
const DURATION = 4
const BACKGROUND = [0x0b, 0x10, 0x21]
const RECT_COLOR = [0x1f, 0x6f, 0xeb]

function pixel(png: PNG, x: number, y: number): number[] {
  const i = (y * png.width + x) * 4
  return [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!]
}

let browser: Browser
let page: Page

beforeAll(async () => {
  execSync('pnpm build', { cwd: pkgDir, stdio: 'ignore' })
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: CHROME_ARGS })
  page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  await page.goto(pathToFileURL(bundle).href)
  await page.waitForFunction(() => typeof window.renderer !== 'undefined')
})

afterAll(async () => {
  await browser?.close()
})

describe('throwaway renderer page', () => {
  it('builds to one HTML file under 1 MB', () => {
    expect(existsSync(bundle)).toBe(true)
    expect(statSync(bundle).size).toBeLessThan(1_000_000)
  })

  it('seek(1.5) moves the rectangle where GSAP says and leaves background behind', async () => {
    const t = 1.5
    const b64 = await page.evaluate(async (time) => {
      await window.renderer.seek(time)
      return window.renderer.captureBase64()
    }, t)
    const png = PNG.sync.read(Buffer.from(b64, 'base64'))
    expect(png.width).toBe(1920)
    expect(png.height).toBe(1080)

    const x = RECT_X_FROM + ((RECT_X_TO - RECT_X_FROM) * t) / DURATION // 660
    const cx = Math.round(x + RECT_SIZE / 2)
    const cy = RECT_Y + RECT_SIZE / 2
    expect(pixel(png, cx, cy)).toEqual(RECT_COLOR)

    // Where the rectangle was at t = 0 is background again.
    expect(pixel(png, RECT_X_FROM + RECT_SIZE / 2, cy)).toEqual(BACKGROUND)
    // And just past the rectangle's right edge is background.
    expect(pixel(png, Math.round(x) + RECT_SIZE + 4, cy)).toEqual(BACKGROUND)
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
