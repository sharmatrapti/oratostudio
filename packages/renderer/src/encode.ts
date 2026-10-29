// Rungs 1 and 2 (WebCodecs in the page, chunks to the host) and rung 3 (raw RGBA to the host).
// Unchanged from WP 0.4 apart from taking the canvas and seek from the scene graph.
import type { EncodeConfig, EncodeMode, HostMessage } from './api.js'
import { captureRgba, toBase64 } from './capture.js'
import { Sink } from './sink.js'

export interface Stage {
  canvas(): HTMLCanvasElement
  seek(t: number): Promise<void>
}

export async function waitForQueue(enc: VideoEncoder, max: number): Promise<void> {
  while (enc.encodeQueueSize > max) {
    await new Promise<void>((resolve) =>
      enc.addEventListener('dequeue', () => resolve(), { once: true }),
    )
  }
}

export class WebCodecsEncoder {
  private encoder: VideoEncoder | null = null
  private sink: Sink | null = null
  private cfg: EncodeConfig | null = null
  private frames = 0
  private chunks = 0
  private firstChunkSent = false
  private error: Error | null = null

  constructor(private readonly stage: Stage) {}

  async start(cfg: EncodeConfig): Promise<EncodeMode> {
    if (typeof VideoEncoder === 'undefined') return 'unsupported'
    const canvas = this.stage.canvas()
    if (canvas.width !== cfg.width || canvas.height !== cfg.height) {
      throw new Error(
        `encode size ${cfg.width}x${cfg.height} differs from the loaded scene ${canvas.width}x${canvas.height}`,
      )
    }
    const base: VideoEncoderConfig = {
      codec: cfg.codec,
      width: cfg.width,
      height: cfg.height,
      bitrate: cfg.bitrate,
      framerate: cfg.fps,
      latencyMode: 'quality',
      avc: { format: 'avc' },
    }
    const wanted: HardwareAcceleration = cfg.hardware ? 'prefer-hardware' : 'prefer-software'
    const support = await VideoEncoder.isConfigSupported({ ...base, hardwareAcceleration: wanted })
    if (!support.supported) return 'unsupported'

    const sink = new Sink(cfg.wsUrl)
    await sink.ready()
    sink.message({
      type: 'start',
      mode: 'chunks',
      codec: cfg.codec,
      width: cfg.width,
      height: cfg.height,
      fps: cfg.fps,
    })
    this.sink = sink
    this.cfg = cfg
    this.frames = 0
    this.chunks = 0
    this.firstChunkSent = false
    this.error = null

    this.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const bytes = new Uint8Array(chunk.byteLength)
        chunk.copyTo(bytes)
        const msg: HostMessage = {
          type: 'chunk',
          kind: chunk.type,
          timestamp: chunk.timestamp,
          duration: chunk.duration ?? null,
          byteLength: bytes.byteLength,
        }
        const desc = meta?.decoderConfig?.description
        if (!this.firstChunkSent && desc) {
          const view =
            desc instanceof ArrayBuffer || desc instanceof SharedArrayBuffer
              ? new Uint8Array(desc)
              : new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength)
          msg.description = toBase64(view)
        }
        this.firstChunkSent = true
        this.chunks++
        sink.message(msg)
        void sink.binary(bytes)
      },
      error: (e) => {
        this.error = e instanceof Error ? e : new Error(String(e))
      },
    })
    this.encoder.configure({ ...base, hardwareAcceleration: wanted })
    return cfg.hardware ? 'hardware' : 'software'
  }

  async frame(t: number): Promise<void> {
    if (!this.encoder || !this.cfg) throw new Error('encode.start() has not been called')
    if (this.error) throw this.error
    await this.stage.seek(t)
    const interval = this.cfg.keyFrameInterval ?? 60
    const us = Math.round((this.frames / this.cfg.fps) * 1_000_000)
    const frame = new VideoFrame(this.stage.canvas(), {
      timestamp: us,
      duration: Math.round(1_000_000 / this.cfg.fps),
    })
    this.encoder.encode(frame, { keyFrame: this.frames % interval === 0 })
    frame.close()
    this.frames++
    await waitForQueue(this.encoder, 4)
  }

  async finish(): Promise<{ frames: number; chunks: number }> {
    if (!this.encoder || !this.sink) throw new Error('encode.start() has not been called')
    await this.encoder.flush()
    this.encoder.close()
    if (this.error) throw this.error
    this.sink.message({ type: 'end', frames: this.frames, chunks: this.chunks })
    await this.sink.close()
    const result = { frames: this.frames, chunks: this.chunks }
    this.encoder = null
    this.sink = null
    this.cfg = null
    return result
  }
}

export class RawStreamer {
  private sink: Sink | null = null
  private frames = 0

  constructor(private readonly stage: Stage) {}

  async start(wsUrl: string, fps: number): Promise<void> {
    const canvas = this.stage.canvas()
    this.sink = new Sink(wsUrl)
    await this.sink.ready()
    this.frames = 0
    this.sink.message({
      type: 'start',
      mode: 'rgba',
      width: canvas.width,
      height: canvas.height,
      fps,
    })
  }

  async frame(t: number): Promise<void> {
    if (!this.sink) throw new Error('raw.start() has not been called')
    await this.stage.seek(t)
    const bytes = captureRgba(this.stage.canvas())
    this.sink.message({ type: 'frame', index: this.frames, byteLength: bytes.byteLength })
    await this.sink.binary(bytes)
    this.frames++
    // At most 4 frames (32 MB at 1080p) in flight between the page and ffmpeg's stdin.
    await this.sink.sent(4)
  }

  async finish(): Promise<{ frames: number }> {
    if (!this.sink) throw new Error('raw.start() has not been called')
    this.sink.message({ type: 'end', frames: this.frames, chunks: 0 })
    await this.sink.close()
    this.sink = null
    return { frames: this.frames }
  }
}
