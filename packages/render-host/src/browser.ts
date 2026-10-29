import { chromium, type Browser, type Page } from 'playwright'

// D6 / spec 8.1: full Chrome through Playwright's `chrome` channel (GPU-capable new headless,
// H.264 and AAC decoders). Flags: ANGLE on D3D11, ignore the GPU blocklist, no throttling.

export const CHROME_ARGS = [
  '--use-angle=d3d11',
  '--ignore-gpu-blocklist',
  '--enable-gpu-rasterization',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--autoplay-policy=no-user-gesture-required',
]

/** The vendor's hidden-window trick: a real window, parked far off every screen. */
export const HEADED_OFFSCREEN_ARGS = ['--window-position=-32000,-32000', '--window-size=320,200']

export type BrowserMode = 'headless' | 'headed-offscreen'

export interface LaunchedBrowser {
  browser: Browser
  page: Page
  mode: BrowserMode
  chromeVersion: string
  close(): Promise<void>
}

export async function launchBrowser(
  mode: BrowserMode = 'headless',
  extraArgs: string[] = [],
): Promise<LaunchedBrowser> {
  const headless = mode === 'headless'
  const browser = await chromium.launch({
    channel: 'chrome',
    headless,
    // Chrome takes the last value of a repeated switch, so extras override the defaults.
    args: [...CHROME_ARGS, ...(headless ? [] : HEADED_OFFSCREEN_ARGS), ...extraArgs],
  })
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  return {
    browser,
    page,
    mode,
    chromeVersion: browser.version(),
    close: () => browser.close(),
  }
}

/** True when the WebGL renderer string names a software rasteriser. */
export function isSoftwareWebgl(renderer: string): boolean {
  return /swiftshader|software|llvmpipe|mesa offscreen/i.test(renderer)
}

/** Cheap WebGL renderer read on a blank page, before the render page is even loaded. */
export async function readWebglRenderer(page: Page): Promise<string> {
  return page.evaluate(() => {
    const c = document.createElement('canvas')
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null
    if (!gl) return 'none'
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  })
}
