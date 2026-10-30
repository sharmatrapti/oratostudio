import {
  fitLadder,
  resolveScene,
  tableMeasure,
  type MeasureSpec,
  type ResolveOptions,
  type ResolvedScene,
  type Scene,
  type TextMetrics,
} from '@oratostudio/scene-schema'
import type { RenderSession } from './session.js'

// Text fit measured by the render page (spec 07, section 5.1): the resolver is synchronous,
// so a resolve runs against a per-session cache of the page's answers; cache misses are
// answered by the table mock for that pass, collected, measured in one page round trip, and
// the resolve runs again. A miss prefetches the whole shrink ladder below its size, so a scene
// usually settles in two or three round trips and later edits hit the cache.

const MAX_ROUNDS = 6
/** The ladder is prefetched down to this share of the missed size (role minimums are above it). */
const LADDER_FLOOR = 0.5

const caches = new WeakMap<RenderSession, Map<string, TextMetrics>>()

function cacheOf(session: RenderSession): Map<string, TextMetrics> {
  let c = caches.get(session)
  if (!c) {
    c = new Map()
    caches.set(session, c)
  }
  return c
}

export function measureKey(s: MeasureSpec): string {
  return JSON.stringify([s.font, s.fontSize, s.weight, s.maxWidth, s.lineHeight, s.text])
}

/** Measure specs in the page and add the answers to the session cache. */
export async function measureInPage(
  session: RenderSession,
  specs: MeasureSpec[],
): Promise<TextMetrics[]> {
  if (specs.length === 0) return []
  const out = await session.page.evaluate(([sp, base]) => window.renderer.measureText(sp, base), [
    specs,
    session.assets.baseUrl,
  ] as const)
  const cache = cacheOf(session)
  specs.forEach((s, i) => cache.set(measureKey(s), out[i]!))
  return out
}

export interface PageResolve {
  resolved: ResolvedScene
  /** Page round trips this resolve needed (0 when every measurement was cached). */
  roundTrips: number
  /** Strings measured in the page by this resolve. */
  measured: number
}

/** `resolveScene` with every text measured by the page's Fabric Textbox. */
export async function resolveWithPage(
  session: RenderSession,
  scene: Scene,
  opts: Omit<ResolveOptions, 'measure'> = {},
): Promise<PageResolve> {
  const cache = cacheOf(session)
  let roundTrips = 0
  let measured = 0
  for (let round = 0; ; round++) {
    const misses = new Map<string, MeasureSpec>()
    const measure = (spec: MeasureSpec): TextMetrics => {
      const key = measureKey(spec)
      const hit = cache.get(key)
      if (hit) return hit
      misses.set(key, spec)
      return tableMeasure(spec)
    }
    const resolved = resolveScene(scene, { ...opts, measure })
    if (misses.size === 0 || round >= MAX_ROUNDS) return { resolved, roundTrips, measured }
    const batch = new Map<string, MeasureSpec>()
    for (const spec of misses.values()) {
      for (const fontSize of fitLadder(spec.fontSize, spec.fontSize * LADDER_FLOOR)) {
        const s = { ...spec, fontSize }
        const key = measureKey(s)
        if (!cache.has(key)) batch.set(key, s)
      }
    }
    await measureInPage(session, [...batch.values()])
    roundTrips++
    measured += batch.size
  }
}

/** Resolve at an explicit frame size (draft renders), measured by the page. */
export async function resolveAtSizeWithPage(
  session: RenderSession,
  scene: Scene,
  width: number,
  height: number,
): Promise<PageResolve> {
  return resolveWithPage(session, { ...scene, settings: { ...scene.settings, width, height } })
}
