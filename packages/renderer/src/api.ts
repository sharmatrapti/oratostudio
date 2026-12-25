// Contract between the render page and the render host (spec 07, section 7).
// WP 1.0: the scene graph is a Fabric StaticCanvas built from a ResolvedScene; text only.
// Image, shape, video and audio elements came in WP 1.1, animation presets in WP 1.2.
import type { MeasureSpec, ResolvedScene, TextMetrics } from '@oratostudio/scene-schema'

export type { MeasureSpec, ResolvedScene, TextMetrics }

export interface ProbeResult {
  userAgent: string
  canvas: { width: number; height: number }
  webgl: { api: 'webgl2' | 'webgl' | 'none'; renderer: string; vendor: string } | null
  videoEncoder: {
    available: boolean
    codec: string
    hardwareConfigSupported: boolean | null
    softwareConfigSupported: boolean | null
    /** 30 frames of the current canvas, prefer-hardware, wall-clock ms; null if unsupported. */
    hardwareTestEncodeMs: number | null
    /** Same with prefer-software. */
    softwareTestEncodeMs: number | null
  }
  /** 60 seek+draw iterations with no encode. */
  drawLoop: { frames: number; ms: number; fps: number }
}

export interface EncodeConfig {
  /** WebCodecs codec string, e.g. `avc1.640034`. */
  codec: string
  width: number
  height: number
  fps: number
  /** Bits per second. */
  bitrate: number
  /** true = prefer-hardware, false = prefer-software. */
  hardware: boolean
  container: 'mp4' | 'webm'
  /** ws:// URL of the host's chunk sink. */
  wsUrl: string
  /** Frames between key frames. Default 60. */
  keyFrameInterval?: number
}

export type EncodeMode = 'hardware' | 'software' | 'unsupported'

/**
 * Messages the page sends over the WebSocket. A text frame carries one of these as JSON;
 * `chunk` and `frame` are each followed by exactly one binary frame with the bytes.
 */
export type HostMessage =
  | { type: 'start'; mode: 'chunks'; codec: string; width: number; height: number; fps: number }
  | { type: 'start'; mode: 'rgba'; width: number; height: number; fps: number }
  | {
      type: 'chunk'
      kind: 'key' | 'delta'
      /** Microseconds. */
      timestamp: number
      duration: number | null
      byteLength: number
      /** avcC / codec description, base64, on the first chunk only. */
      description?: string
    }
  | { type: 'frame'; index: number; byteLength: number }
  | { type: 'end'; frames: number; chunks: number }

/** Messages the host sends back. `ack` confirms a raw frame reached ffmpeg (back-pressure). */
export type PageMessage = { type: 'ack'; index: number }

export interface LoadResult {
  /** Font families loaded through FontFace. */
  fonts: string[]
  /** Media assets preloaded (images, videos). WP 1.1. */
  assets: number
  /** Drawn elements created. */
  elements: number
  /** How each scene boundary will be drawn (WP 1.3). */
  transitions: { sceneId: string; name: string; path: 'gl' | '2d' }[]
  /** Degradations the render result must carry, e.g. a transition on software WebGL. */
  warnings: string[]
}

export interface OverlayOptions {
  /** Rule-of-thirds lines. Default true. */
  thirds?: boolean
  /** 5% safe and 10% title-safe rectangles. Default true. */
  safe?: boolean
  /** Slot outlines with their names. Default true. */
  slots?: boolean
  /** Boxes and ids of the visible elements. Default true. */
  boxes?: boolean
  /** Element ids drawn in the warning colour (linter issues). */
  highlight?: string[]
  /** Shown size over stage size, below 1 for a preview; keeps lines at least 1 px. */
  scale?: number
}

/** One frame scaled down from the stage (spec 6.1 render_frame, WP 1.7). */
export interface PreviewOptions {
  t: number
  width: number
  height: number
  overlay?: boolean | OverlayOptions
}

export interface ContactSheetOptions {
  /** Global seconds, one tile each. */
  times: number[]
  /** Stamp per tile, e.g. "s1 · 2.50 s". */
  labels: string[]
  columns: number
  /** Tile size; the stage is scaled into it. Default the stage size. */
  tile?: { width: number; height: number }
  /** Guides on every tile. */
  overlay?: boolean | OverlayOptions
}

export interface LoadOptions {
  /** `prefer-2d` draws every transition that has a 2D equivalent in 2D (tests). */
  transitions?: 'auto' | 'prefer-2d'
}

/**
 * Asset server mounts the page expects under `baseUrl` (spec 8.1):
 *   `<baseUrl>/assets/...`   the packages/assets folder (fonts, presets)
 *   `<baseUrl>/project/...`  the open project folder (media/)
 */
export const ASSETS_MOUNT = 'assets'
export const PROJECT_MOUNT = 'project'

/** What the page holds for one drawn element, for tests and the guides overlay (WP 1.4). */
export interface ElementInfo {
  id: string
  sceneId: string
  kind: string
  start: number
  end: number
  visible: boolean
  left: number
  top: number
  width: number
  height: number
  scaleX: number
  scaleY: number
  cropX: number
  cropY: number
  /** Drawn objects: 1, or the fragment count of split text (WP 1.2). */
  parts: number
  /** A character's frames: decoded forward, or sought in a <video> (WP 2.11). */
  frames?: 'decode' | 'seek'
}

export interface Renderer {
  readonly size: { width: number; height: number }
  /** Total length of the loaded scene in seconds; 0 before load. */
  readonly duration: number
  load(scene: ResolvedScene, baseUrl: string, opts?: LoadOptions): Promise<LoadResult>
  seek(t: number): Promise<void>
  /** The Fabric objects' geometry as of the last seek. */
  elements(): ElementInfo[]
  /**
   * Lay each string out in the Fabric Textbox the render uses (spec 5.1, WP 1.4). Bundled
   * font families are loaded first; a scene's font assets need that scene loaded.
   */
  measureText(specs: MeasureSpec[], baseUrl: string): Promise<TextMetrics[]>
  /** Draw layout guides over the current frame (WP 1.4); the next seek erases them. */
  overlay(opts?: OverlayOptions): void
  /** The frame at `t` scaled to the preview size as a PNG, base64 (WP 1.7). */
  preview(opts: PreviewOptions): Promise<string>
  /** Frames at the given times as one PNG sheet, base64 (WP 1.6). */
  contactSheet(opts: ContactSheetOptions): Promise<string>
  capture(kind: 'png' | 'rgba'): Promise<Uint8Array>
  /** Same as `capture('png')` but base64, for Playwright `evaluate` round trips. */
  captureBase64(): Promise<string>
  probe(): Promise<ProbeResult>
  /** Rungs 1 and 2: encode in the page, stream chunks to the host. */
  encode: {
    start(cfg: EncodeConfig): Promise<EncodeMode>
    frame(t: number): Promise<void>
    finish(): Promise<{ frames: number; chunks: number }>
  }
  /** Rung 3: stream raw RGBA frames to the host, which pipes them to ffmpeg. */
  raw: {
    start(wsUrl: string, fps: number): Promise<void>
    frame(t: number): Promise<void>
    finish(): Promise<{ frames: number }>
  }
}

declare global {
  interface Window {
    renderer: Renderer
  }
}
