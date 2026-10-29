// Throwaway render page (WP 0.3). Proves the host loop: seek, capture, probe, encode.
// Draws a rectangle that GSAP moves across the canvas, plus the time stamp.
// Determinism: no requestAnimationFrame, no Date.now() in drawing; all time comes from seek(t).

import { gsap } from 'gsap'
import type {
  EncodeConfig,
  EncodeMode,
  HostMessage,
  PageMessage,
  ProbeResult,
  ThrowawayRenderer,
  ThrowawayScene,
} from './api.js'

export const BACKGROUND = '#0B1021'
export const RECT_COLOR = '#1F6FEB'
export const RECT_SIZE = 240
export const RECT_Y = 420
export const RECT_X_FROM = 120
export const RECT_X_TO = 1560

gsap.ticker.lagSmoothing(0)

const canvas = document.getElementById('stage') as HTMLCanvasElement
const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!

const state = { x: RECT_X_FROM }
let currentTime = 0
let duration = 4
let timeline = gsap.timeline({ paused: true })

function buildTimeline(): void {
  timeline.kill()
  state.x = RECT_X_FROM
  timeline = gsap.timeline({ paused: true })
  timeline.fromTo(state, { x: RECT_X_FROM }, { x: RECT_X_TO, duration, ease: 'none' }, 0)
}

function draw(t: number): void {
  ctx.fillStyle = BACKGROUND
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = RECT_COLOR
  ctx.fillRect(Math.round(state.x), RECT_Y, RECT_SIZE, RECT_SIZE)
  ctx.fillStyle = '#FFFFFF'
  ctx.font = '48px monospace'
  ctx.textBaseline = 'top'
  ctx.fillText(`t = ${t.toFixed(3)} s`, 40, 40)
}

async function seek(t: number): Promise<void> {
  currentTime = t
  timeline.seek(t, false)
  draw(t)
}

function toBase64(bytes: Uint8Array): string {
  let s = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) {
    s += String.fromCharCode(...bytes.subarray(i, i + step))
  }
  return btoa(s)
}

async function capturePng(): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('canvas.toBlob returned null')
  return new Uint8Array(await blob.arrayBuffer())
}

function captureRgba(): Uint8Array {
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength)
}

// ---------------------------------------------------------------- WebSocket sink

const WS_HIGH_WATER = 64 * 1024 * 1024

class Sink {
  private ws: WebSocket
  private opened: Promise<void>
  /** Raw frames sent minus frames the host has acknowledged. */
  private outstanding = 0

  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.binaryType = 'arraybuffer'
    this.opened = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true })
      this.ws.addEventListener('error', () => reject(new Error(`WebSocket error on ${url}`)), {
        once: true,
      })
    })
    this.ws.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string') return
      const m = JSON.parse(ev.data) as PageMessage
      if (m.type === 'ack') this.outstanding--
    })
  }

  ready(): Promise<void> {
    return this.opened
  }

  /** Count one unacknowledged frame, then wait until at most `max` are in flight. */
  async sent(max: number): Promise<void> {
    this.outstanding++
    while (this.outstanding > max) await new Promise((r) => setTimeout(r, 1))
  }

  message(m: HostMessage): void {
    this.ws.send(JSON.stringify(m))
  }

  async binary(bytes: Uint8Array): Promise<void> {
    while (this.ws.bufferedAmount > WS_HIGH_WATER) await new Promise((r) => setTimeout(r, 2))
    this.ws.send(bytes)
  }

  async close(): Promise<void> {
    while (this.ws.bufferedAmount > 0) await new Promise((r) => setTimeout(r, 2))
    await new Promise<void>((resolve) => {
      this.ws.addEventListener('close', () => resolve(), { once: true })
      this.ws.close(1000, 'done')
    })
  }
}

// ---------------------------------------------------------------- Rungs 1 and 2: WebCodecs

let encoder: VideoEncoder | null = null
let sink: Sink | null = null
let encodeCfg: EncodeConfig | null = null
let encodedFrames = 0
let sentChunks = 0
let firstChunkSent = false
let encodeError: Error | null = null

async function encodeStart(cfg: EncodeConfig): Promise<EncodeMode> {
  if (typeof VideoEncoder === 'undefined') return 'unsupported'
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

  sink = new Sink(cfg.wsUrl)
  await sink.ready()
  sink.message({
    type: 'start',
    mode: 'chunks',
    codec: cfg.codec,
    width: cfg.width,
    height: cfg.height,
    fps: cfg.fps,
  })

  encodeCfg = cfg
  encodedFrames = 0
  sentChunks = 0
  firstChunkSent = false
  encodeError = null

  const pending: Promise<void>[] = []
  encoder = new VideoEncoder({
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
      if (!firstChunkSent && desc) {
        const view =
          desc instanceof ArrayBuffer || desc instanceof SharedArrayBuffer
            ? new Uint8Array(desc)
            : new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength)
        msg.description = toBase64(view)
      }
      firstChunkSent = true
      sentChunks++
      sink!.message(msg)
      pending.push(sink!.binary(bytes))
    },
    error: (e) => {
      encodeError = e instanceof Error ? e : new Error(String(e))
    },
  })
  encoder.configure({ ...base, hardwareAcceleration: wanted })
  return cfg.hardware ? 'hardware' : 'software'
}

async function waitForQueue(enc: VideoEncoder, max: number): Promise<void> {
  while (enc.encodeQueueSize > max) {
    await new Promise<void>((resolve) =>
      enc.addEventListener('dequeue', () => resolve(), { once: true }),
    )
  }
}

async function encodeFrame(t: number): Promise<void> {
  if (!encoder || !encodeCfg) throw new Error('encode.start() has not been called')
  if (encodeError) throw encodeError
  await seek(t)
  const interval = encodeCfg.keyFrameInterval ?? 60
  const us = Math.round((encodedFrames / encodeCfg.fps) * 1_000_000)
  const frame = new VideoFrame(canvas, {
    timestamp: us,
    duration: Math.round(1_000_000 / encodeCfg.fps),
  })
  encoder.encode(frame, { keyFrame: encodedFrames % interval === 0 })
  frame.close()
  encodedFrames++
  await waitForQueue(encoder, 4)
}

async function encodeFinish(): Promise<{ frames: number; chunks: number }> {
  if (!encoder || !sink) throw new Error('encode.start() has not been called')
  await encoder.flush()
  encoder.close()
  if (encodeError) throw encodeError
  sink.message({ type: 'end', frames: encodedFrames, chunks: sentChunks })
  await sink.close()
  const result = { frames: encodedFrames, chunks: sentChunks }
  encoder = null
  sink = null
  encodeCfg = null
  return result
}

// ---------------------------------------------------------------- Rung 3: raw RGBA

let rawSink: Sink | null = null
let rawFrames = 0

async function rawStart(wsUrl: string, fps: number): Promise<void> {
  rawSink = new Sink(wsUrl)
  await rawSink.ready()
  rawFrames = 0
  rawSink.message({ type: 'start', mode: 'rgba', width: canvas.width, height: canvas.height, fps })
}

async function rawFrame(t: number): Promise<void> {
  if (!rawSink) throw new Error('raw.start() has not been called')
  await seek(t)
  const bytes = captureRgba()
  rawSink.message({ type: 'frame', index: rawFrames, byteLength: bytes.byteLength })
  await rawSink.binary(bytes)
  rawFrames++
  // At most 4 frames (32 MB at 1080p) in flight between the page and ffmpeg's stdin.
  await rawSink.sent(4)
}

async function rawFinish(): Promise<{ frames: number }> {
  if (!rawSink) throw new Error('raw.start() has not been called')
  rawSink.message({ type: 'end', frames: rawFrames, chunks: 0 })
  await rawSink.close()
  rawSink = null
  return { frames: rawFrames }
}

// ---------------------------------------------------------------- Probe

function probeWebgl(): ProbeResult['webgl'] {
  const c = document.createElement('canvas')
  let api: 'webgl2' | 'webgl' = 'webgl2'
  let gl = c.getContext('webgl2') as WebGL2RenderingContext | WebGLRenderingContext | null
  if (!gl) {
    api = 'webgl'
    gl = c.getContext('webgl')
  }
  if (!gl) return { api: 'none', renderer: '', vendor: '' }
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  const renderer = ext
    ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
    : String(gl.getParameter(gl.RENDERER))
  const vendor = ext
    ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL))
    : String(gl.getParameter(gl.VENDOR))
  return { api, renderer, vendor }
}

async function timedTestEncode(
  codec: string,
  accel: HardwareAcceleration,
  frames: number,
): Promise<number | null> {
  const cfg: VideoEncoderConfig = {
    codec,
    width: canvas.width,
    height: canvas.height,
    bitrate: 8_000_000,
    framerate: 30,
    hardwareAcceleration: accel,
    avc: { format: 'avc' },
  }
  const support = await VideoEncoder.isConfigSupported(cfg)
  if (!support.supported) return null
  let failed: Error | null = null
  const enc = new VideoEncoder({
    output: () => {},
    error: (e) => {
      failed = e instanceof Error ? e : new Error(String(e))
    },
  })
  enc.configure(cfg)
  const t0 = performance.now()
  for (let i = 0; i < frames; i++) {
    await seek(i / 30)
    const vf = new VideoFrame(canvas, { timestamp: Math.round((i / 30) * 1e6) })
    enc.encode(vf, { keyFrame: i === 0 })
    vf.close()
    await waitForQueue(enc, 4)
  }
  try {
    await enc.flush()
  } catch (e) {
    failed = e instanceof Error ? e : new Error(String(e))
  }
  enc.close()
  if (failed) return null
  return performance.now() - t0
}

async function probe(): Promise<ProbeResult> {
  const codec = 'avc1.640034'
  const saved = currentTime
  const webgl = probeWebgl()

  const videoEncoder: ProbeResult['videoEncoder'] = {
    available: typeof VideoEncoder !== 'undefined',
    codec,
    hardwareConfigSupported: null,
    softwareConfigSupported: null,
    hardwareTestEncodeMs: null,
    softwareTestEncodeMs: null,
  }
  if (videoEncoder.available) {
    const base: VideoEncoderConfig = {
      codec,
      width: canvas.width,
      height: canvas.height,
      bitrate: 8_000_000,
      framerate: 30,
      avc: { format: 'avc' },
    }
    videoEncoder.hardwareConfigSupported =
      (await VideoEncoder.isConfigSupported({ ...base, hardwareAcceleration: 'prefer-hardware' }))
        .supported ?? false
    videoEncoder.softwareConfigSupported =
      (await VideoEncoder.isConfigSupported({ ...base, hardwareAcceleration: 'prefer-software' }))
        .supported ?? false
    videoEncoder.hardwareTestEncodeMs = await timedTestEncode(codec, 'prefer-hardware', 30)
    videoEncoder.softwareTestEncodeMs = await timedTestEncode(codec, 'prefer-software', 30)
  }

  const frames = 60
  const t0 = performance.now()
  for (let i = 0; i < frames; i++) await seek(i / 30)
  const ms = performance.now() - t0

  await seek(saved)
  return {
    userAgent: navigator.userAgent,
    canvas: { width: canvas.width, height: canvas.height },
    webgl,
    videoEncoder,
    drawLoop: { frames, ms, fps: (frames / ms) * 1000 },
  }
}

// ---------------------------------------------------------------- Public API

const renderer: ThrowawayRenderer = {
  get size() {
    return { width: canvas.width, height: canvas.height }
  },
  async load(scene: ThrowawayScene, _baseUrl: string) {
    canvas.width = scene.width ?? 1920
    canvas.height = scene.height ?? 1080
    duration = scene.duration ?? 4
    buildTimeline()
    await seek(0)
    return { fonts: [], assets: 0 }
  },
  seek,
  async capture(kind) {
    return kind === 'png' ? capturePng() : captureRgba()
  },
  async captureBase64() {
    return toBase64(await capturePng())
  },
  probe,
  encode: { start: encodeStart, frame: encodeFrame, finish: encodeFinish },
  raw: { start: rawStart, frame: rawFrame, finish: rawFinish },
}

window.renderer = renderer
void renderer.load({}, '')
