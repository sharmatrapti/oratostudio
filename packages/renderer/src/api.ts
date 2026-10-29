// Contract between the render page and the render host (spec 07, section 7).
// WP 0.3 implements the throwaway subset: a rectangle moving under GSAP and a time stamp.
// The scene graph (Fabric) arrives in WP 1.0 and 1.1 behind the same names.

export interface ThrowawayScene {
  width?: number
  height?: number
  /** Seconds. The rectangle crosses the canvas once over this duration. */
  duration?: number
}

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

export interface ThrowawayRenderer {
  readonly size: { width: number; height: number }
  load(scene: ThrowawayScene, baseUrl: string): Promise<{ fonts: string[]; assets: number }>
  seek(t: number): Promise<void>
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
    renderer: ThrowawayRenderer
  }
}
