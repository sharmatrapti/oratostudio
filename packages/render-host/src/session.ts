import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import type { Page } from 'playwright'
import type { ResolvedScene } from '@oratostudio/scene-schema'
import { startAssetServer, type AssetServer } from './assetServer.js'
import {
  isSoftwareWebgl,
  launchBrowser,
  readWebglRenderer,
  type BrowserMode,
  type LaunchedBrowser,
} from './browser.js'
import type { LoadOptions, LoadResult } from './pageApi.js'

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

/** The `packages/assets` folder (fonts, presets), mounted as `assets` for the page. */
export function assetsDir(): string {
  return dirname(require.resolve('@oratostudio/assets/package.json'))
}

/** Mount names the page expects (renderer api.ts): `assets` and `project`. */
export const ASSETS_MOUNT = 'assets'
export const PROJECT_MOUNT = 'project'

export interface RenderSession {
  page: Page
  mode: BrowserMode
  chromeVersion: string
  webglRenderer: string
  assets: AssetServer
  pageUrl: string
  /** The scene the page currently holds, or null before the first load. */
  readonly scene: ResolvedScene | null
  /** Load a resolved scene into the page; a scene equal to the loaded one is skipped. */
  load(
    scene: ResolvedScene,
    opts?: { force?: boolean; page?: LoadOptions },
  ): Promise<LoadResult | null>
  /** What the page reported for the scene it holds (also when `load` skipped it). */
  readonly lastLoad: LoadResult | null
  /** Point the `project` mount at a folder (its `media/` is served to the page). */
  mountProject(dir: string): void
  close(): Promise<void>
}

export interface SessionOptions {
  /** Force a mode instead of probing for SwiftShader. */
  mode?: BrowserMode
  /** The open project folder, mounted as `project`. */
  projectDir?: string
  /** Extra asset mounts. */
  mounts?: Record<string, string>
  /** Extra Chrome switches after the defaults, e.g. `--use-angle=swiftshader` in tests. */
  chromeArgs?: string[]
}

export function sceneHash(scene: ResolvedScene): string {
  return createHash('sha1').update(JSON.stringify(scene)).digest('hex')
}

/**
 * Asset server + Chrome + the render page, ready for `load`. If headless Chrome lands on
 * SwiftShader, relaunches headed with the window off-screen (D6) and records the mode.
 */
export async function openSession(opts: SessionOptions = {}): Promise<RenderSession> {
  const mounts: Record<string, string> = {
    renderer: rendererDistDir(),
    [ASSETS_MOUNT]: assetsDir(),
    ...(opts.mounts ?? {}),
  }
  if (opts.projectDir) mounts[PROJECT_MOUNT] = opts.projectDir
  const assets = await startAssetServer(mounts)

  let launched: LaunchedBrowser = await launchBrowser(opts.mode ?? 'headless', opts.chromeArgs)
  let webglRenderer = await readWebglRenderer(launched.page)
  if (!opts.mode && isSoftwareWebgl(webglRenderer)) {
    await launched.close()
    launched = await launchBrowser('headed-offscreen', opts.chromeArgs)
    webglRenderer = await readWebglRenderer(launched.page)
  }

  const pageUrl = assets.url('renderer', 'index.html')
  await launched.page.goto(pageUrl)
  await launched.page.waitForFunction(() => typeof window.renderer !== 'undefined')

  let current: ResolvedScene | null = null
  let currentHash = ''
  let lastLoad: LoadResult | null = null

  return {
    page: launched.page,
    mode: launched.mode,
    chromeVersion: launched.chromeVersion,
    webglRenderer,
    assets,
    pageUrl,
    get scene() {
      return current
    },
    get lastLoad() {
      return lastLoad
    },
    async load(scene, o = {}) {
      const hash = sceneHash(scene)
      const hashed = o.page?.transitions ? `${hash}:${o.page.transitions}` : hash
      if (!o.force && hashed === currentHash) return null
      const result = await launched.page.evaluate(
        ([s, base, po]) => window.renderer.load(s, base, po),
        [scene, assets.baseUrl, o.page ?? {}] as const,
      )
      lastLoad = result
      current = scene
      currentHash = hashed
      return result
    },
    mountProject(dir) {
      assets.mount(PROJECT_MOUNT, dir)
    },
    close: async () => {
      await launched.close()
      await assets.close()
    },
  }
}
