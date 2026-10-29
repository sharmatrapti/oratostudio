import type { ProbeResult } from './api.js'
import { waitForQueue, type Stage } from './encode.js'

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
  stage: Stage,
  codec: string,
  accel: HardwareAcceleration,
  frames: number,
): Promise<number | null> {
  const canvas = stage.canvas()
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
    await stage.seek(i / 30)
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

/** GPU string, WebCodecs support with timed test encodes, and a draw-only loop (spec 8.2). */
export async function probe(stage: Stage, currentTime: number): Promise<ProbeResult> {
  const codec = 'avc1.640034'
  const canvas = stage.canvas()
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
    videoEncoder.hardwareTestEncodeMs = await timedTestEncode(stage, codec, 'prefer-hardware', 30)
    videoEncoder.softwareTestEncodeMs = await timedTestEncode(stage, codec, 'prefer-software', 30)
  }

  const frames = 60
  const t0 = performance.now()
  for (let i = 0; i < frames; i++) await stage.seek(i / 30)
  const ms = performance.now() - t0

  await stage.seek(currentTime)
  return {
    userAgent: navigator.userAgent,
    canvas: { width: canvas.width, height: canvas.height },
    webgl,
    videoEncoder,
    drawLoop: { frames, ms, fps: (frames / ms) * 1000 },
  }
}
