import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import type { Page } from 'playwright'
import { startAssetServer, type AssetServer } from './assetServer.js'
import {
  isSoftwareWebgl,
  launchBrowser,
  readWebglRenderer,
  type BrowserMode,
  type LaunchedBrowser,
} from './browser.js'
import type { ThrowawayScene } from './pageApi.js'

const require = createRequire(import.meta.url)

/** Folder holding the built render page (`@oratostudio/renderer/dist/index.html`). */
export function rendererDistDir(): string {
  let html: string
  try {
    html = require.resolve('@oratostudio/renderer/dist/index.html')
  } catch {
    throw new Error('renderer bundle not found: run `pnpm --filter @oratostudio/renderer build`')
  }
  if (!existsSync(html)) throw new Error(`renderer bundle missing at ${html}`)
  return dirname(html)
}

export interface RenderSession {
  page: Page
  mode: BrowserMode
  chromeVersion: string
  webglRenderer: string
  assets: AssetServer
  pageUrl: string
  close(): Promise<void>
}

export interface SessionOptions {
  /** Force a mode instead of probing for SwiftShader. */
  mode?: BrowserMode
  /** Extra asset mounts, e.g. `{ project: 'D:/videos/demo' }`. */
  mounts?: Record<string, string>
  scene?: ThrowawayScene
}

/**
 * Asset server + Chrome + the render page, loaded and ready. If headless Chrome lands on
 * SwiftShader, relaunches headed with the window off-screen (D6) and records the mode.
 */
export async function openSession(opts: SessionOptions = {}): Promise<RenderSession> {
  const assets = await startAssetServer({ renderer: rendererDistDir(), ...(opts.mounts ?? {}) })

  let launched: LaunchedBrowser = await launchBrowser(opts.mode ?? 'headless')
  let webglRenderer = await readWebglRenderer(launched.page)
  if (!opts.mode && isSoftwareWebgl(webglRenderer)) {
    await launched.close()
    launched = await launchBrowser('headed-offscreen')
    webglRenderer = await readWebglRenderer(launched.page)
  }

  const pageUrl = assets.url('renderer', 'index.html')
  await launched.page.goto(pageUrl)
  await launched.page.waitForFunction(() => typeof window.renderer !== 'undefined')
  await launched.page.evaluate(([scene, base]) => window.renderer.load(scene, base), [
    opts.scene ?? {},
    assets.baseUrl,
  ] as const)

  return {
    page: launched.page,
    mode: launched.mode,
    chromeVersion: launched.chromeVersion,
    webglRenderer,
    assets,
    pageUrl,
    close: async () => {
      await launched.close()
      await assets.close()
    },
  }
}
