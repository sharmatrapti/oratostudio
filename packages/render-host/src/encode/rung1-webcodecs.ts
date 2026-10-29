import { closeSync, openSync, renameSync, rmSync, writeSync } from 'node:fs'
import { Muxer, StreamTarget } from 'mp4-muxer'
import type { Page } from 'playwright'
import { frameCount, frameLoop } from '../frameLoop.js'
import type { EncodeConfig, EncodeMode } from '../pageApi.js'
import { startSink } from './sink.js'

// Rungs 1 and 2 (spec 8.3): WebCodecs VideoEncoder in the page, H.264 chunks over the
// WebSocket, mp4-muxer in Node. The first chunk carries decoderConfig.description (avcC);
// without it the MP4 has no codec configuration and does not play.

export interface WebCodecsRenderOptions {
  out: string
  width: number
  height: number
  fps: number
  seconds: number
  /** true = rung 1 (prefer-hardware), false = rung 2 (prefer-software). */
  hardware: boolean
  bitrate?: number
  codec?: string
}

export type RenderOutcome =
  | {
      ok: true
      rung: 1 | 2 | 3
      file: string
      frames: number
      /** Wall-clock ms for the frame loop including encode and mux. */
      ms: number
      detail: string
    }
  | { ok: false; rung: 1 | 2 | 3; reason: string }

export async function renderWebCodecs(
  page: Page,
  opts: WebCodecsRenderOptions,
): Promise<RenderOutcome> {
  const rung = opts.hardware ? 1 : 2
  const codec = opts.codec ?? 'avc1.640034'
  const frames = frameCount(opts.seconds, opts.fps)
  const part = `${opts.out}.part`
  rmSync(part, { force: true })
  const fd = openSync(part, 'w')

  let muxer: Muxer<StreamTarget> | null = null
  let chunks = 0
  let gotDescription = false

  const sink = await startSink({
    onStart: () => {
      muxer = new Muxer({
        target: new StreamTarget({
          onData: (data, position) => {
            writeSync(fd, data, 0, data.byteLength, position)
          },
        }),
        video: { codec: 'avc', width: opts.width, height: opts.height, frameRate: opts.fps },
        fastStart: false,
        firstTimestampBehavior: 'offset',
      })
    },
    onChunk: (msg, bytes) => {
      if (!muxer) throw new Error('chunk before start')
      let meta: { decoderConfig: { codec: string; description: Uint8Array } } | undefined
      if (msg.description) {
        gotDescription = true
        meta = { decoderConfig: { codec, description: Buffer.from(msg.description, 'base64') } }
      }
      muxer.addVideoChunkRaw(
        bytes,
        msg.kind,
        msg.timestamp,
        msg.duration ?? Math.round(1_000_000 / opts.fps),
        meta,
      )
      chunks++
    },
    onEnd: () => {
      muxer?.finalize()
    },
  })

  try {
    const cfg: EncodeConfig = {
      codec,
      width: opts.width,
      height: opts.height,
      fps: opts.fps,
      bitrate: opts.bitrate ?? 8_000_000,
      hardware: opts.hardware,
      container: 'mp4',
      wsUrl: sink.url,
      keyFrameInterval: 60,
    }
    const mode: EncodeMode = await page.evaluate((c) => window.renderer.encode.start(c), cfg)
    if (mode === 'unsupported') {
      closeSync(fd)
      rmSync(part, { force: true })
      return {
        ok: false,
        rung,
        reason: `VideoEncoder.isConfigSupported(${codec}, ${opts.hardware ? 'prefer-hardware' : 'prefer-software'}) is false in this Chrome`,
      }
    }

    const ms = await frameLoop(frames, opts.fps, async (t) => {
      await page.evaluate((time) => window.renderer.encode.frame(time), t)
    })
    const result = await page.evaluate(() => window.renderer.encode.finish())
    await sink.done
    closeSync(fd)
    if (!gotDescription) {
      rmSync(part, { force: true })
      return {
        ok: false,
        rung,
        reason: 'no decoderConfig.description arrived with the first chunk',
      }
    }
    rmSync(opts.out, { force: true })
    renameSync(part, opts.out)
    return {
      ok: true,
      rung,
      file: opts.out,
      frames: result.frames,
      ms,
      detail: `${mode} WebCodecs ${codec}, ${chunks} chunks, mp4-muxer`,
    }
  } catch (e) {
    try {
      closeSync(fd)
    } catch {
      /* already closed */
    }
    rmSync(part, { force: true })
    return { ok: false, rung, reason: e instanceof Error ? e.message : String(e) }
  } finally {
    await sink.close()
  }
}
