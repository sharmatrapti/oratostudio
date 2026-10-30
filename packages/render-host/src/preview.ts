import type { ResolvedScene } from '@oratostudio/scene-schema'
import type { ContactSheetOptions, OverlayOptions } from './pageApi.js'
import type { RenderSession } from './session.js'

// Previews (spec 6.1, WP 1.7): render_frame and render_contact_sheet draw the scene at the
// project size, exactly as the final render does, and scale each frame down in the page. The
// page keeps that scene between previews: `session.load` skips a scene whose hash it already
// holds, so after the first preview of an edit only the seeks and the PNG encode remain.

export interface PreviewTiming {
  /** False when the page already held this scene and the load was skipped. */
  loaded: boolean
  loadMs: number
  drawMs: number
  totalMs: number
}

export interface PreviewResult {
  /** PNG, base64. */
  data: string
  width: number
  height: number
  timing: PreviewTiming
}

/** Preview size for a width: the project's aspect, height rounded to an even number. */
export function previewSize(
  scene: ResolvedScene,
  width: number,
): { width: number; height: number } {
  const height = Math.max(
    2,
    Math.round((width * scene.settings.height) / scene.settings.width / 2) * 2,
  )
  return { width, height }
}

async function timed(
  session: RenderSession,
  scene: ResolvedScene,
  draw: () => Promise<string>,
): Promise<{ data: string; timing: PreviewTiming }> {
  const t0 = performance.now()
  const loaded = (await session.load(scene)) !== null
  const t1 = performance.now()
  const data = await draw()
  const t2 = performance.now()
  return {
    data,
    timing: {
      loaded,
      loadMs: Math.round(t1 - t0),
      drawMs: Math.round(t2 - t1),
      totalMs: Math.round(t2 - t0),
    },
  }
}

export interface FrameOptions {
  t: number
  width: number
  overlay?: boolean | OverlayOptions
}

/** One frame of the scene at `t`, scaled to `width`. */
export async function previewFrame(
  session: RenderSession,
  scene: ResolvedScene,
  opts: FrameOptions,
): Promise<PreviewResult> {
  const size = previewSize(scene, opts.width)
  const overlay = opts.overlay ?? false
  const { data, timing } = await timed(session, scene, () =>
    session.page.evaluate((o) => window.renderer.preview(o), { t: opts.t, ...size, overlay }),
  )
  return { data, ...size, timing }
}

export interface SheetOptions extends Omit<ContactSheetOptions, 'tile'> {
  /** Tile width; the height follows the project's aspect. */
  tileWidth: number
}

/** The scene at each time as one PNG sheet of tiles `tileWidth` wide. */
export async function previewSheet(
  session: RenderSession,
  scene: ResolvedScene,
  opts: SheetOptions,
): Promise<{ data: string; tile: { width: number; height: number }; timing: PreviewTiming }> {
  const tile = previewSize(scene, opts.tileWidth)
  const sheet: ContactSheetOptions = {
    times: opts.times,
    labels: opts.labels,
    columns: opts.columns,
    tile,
    ...(opts.overlay !== undefined ? { overlay: opts.overlay } : {}),
  }
  const { data, timing } = await timed(session, scene, () =>
    session.page.evaluate((o) => window.renderer.contactSheet(o), sheet),
  )
  return { data, tile, timing }
}
