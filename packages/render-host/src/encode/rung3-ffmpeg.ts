import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { renameSync, rmSync } from 'node:fs'
import type { Readable, Writable } from 'node:stream'
import type { Page } from 'playwright'
import { frameCount, frameLoop } from '../frameLoop.js'
import type { RenderOutcome } from './rung1-webcodecs.js'
import { startSink } from './sink.js'

// Rung 3 (spec 8.3): the page only draws. Raw RGBA frames travel over the WebSocket into
// ffmpeg's stdin (`-f rawvideo -pix_fmt rgba`); h264_nvenc when the probe's test encode
// succeeded, else libx264 -preset veryfast. About 250 MB/s at 1080p30 on localhost.

export interface FfmpegRenderOptions {
  out: string
  width: number
  height: number
  fps: number
  seconds: number
  ffmpeg: string
  encoder: 'h264_nvenc' | 'libx264'
  /** Default: p4 for nvenc, veryfast for x264 (ultrafast for drafts). */
  preset?: string
  bitrate?: number
}

type Ffmpeg = ChildProcessByStdio<Writable, null, Readable>

export async function renderRawFfmpeg(
  page: Page,
  opts: FfmpegRenderOptions,
): Promise<RenderOutcome> {
  const frames = frameCount(opts.seconds, opts.fps)
  const part = `${opts.out}.part`
  rmSync(part, { force: true })
  const preset = opts.preset ?? (opts.encoder === 'h264_nvenc' ? 'p4' : 'veryfast')
  const bitrate = opts.bitrate ?? 8_000_000

  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-s',
    `${opts.width}x${opts.height}`,
    '-r',
    String(opts.fps),
    '-i',
    'pipe:0',
    '-an',
    '-c:v',
    opts.encoder,
    '-preset',
    preset,
    '-b:v',
    String(bitrate),
    '-g',
    '60',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    part,
  ]
  const ff: Ffmpeg = spawn(opts.ffmpeg, args, {
    stdio: ['pipe', 'ignore', 'pipe'],
    windowsHide: true,
  })
  let stderr = ''
  ff.stderr.setEncoding('utf8')
  ff.stderr.on('data', (d: string) => {
    stderr = (stderr + d).slice(-4000)
  })
  const exit = new Promise<number | null>((ok) => ff.once('close', (code) => ok(code)))
  let spawnError: Error | null = null
  ff.once('error', (e) => {
    spawnError = e
  })
  let stdinError: Error | null = null
  ff.stdin.once('error', (e) => {
    stdinError = e
  })

  const frameBytes = opts.width * opts.height * 4
  const sink = await startSink({
    onFrame: async (msg, bytes) => {
      if (bytes.byteLength !== frameBytes) {
        throw new Error(`frame ${msg.index}: ${bytes.byteLength} bytes, expected ${frameBytes}`)
      }
      if (stdinError) throw stdinError
      if (!ff.stdin.write(bytes)) {
        await new Promise<void>((ok) => ff.stdin.once('drain', ok))
      }
    },
    onEnd: () => {
      ff.stdin.end()
    },
  })

  try {
    await page.evaluate(([url, fps]) => window.renderer.raw.start(url, fps), [
      sink.url,
      opts.fps,
    ] as const)
    const ms = await frameLoop(frames, opts.fps, async (t) => {
      await page.evaluate((time) => window.renderer.raw.frame(time), t)
    })
    const result = await page.evaluate(() => window.renderer.raw.finish())
    await sink.done
    const code = await exit
    if (spawnError) throw spawnError
    if (code !== 0) {
      rmSync(part, { force: true })
      return {
        ok: false,
        rung: 3,
        reason: `ffmpeg ${opts.encoder} exited ${code}: ${stderr.trim().split(/\r?\n/).pop() ?? ''}`,
      }
    }
    rmSync(opts.out, { force: true })
    renameSync(part, opts.out)
    return {
      ok: true,
      rung: 3,
      file: opts.out,
      frames: result.frames,
      ms,
      detail: `raw RGBA over ws to ffmpeg ${opts.encoder} -preset ${preset}`,
    }
  } catch (e) {
    ff.kill()
    rmSync(part, { force: true })
    return { ok: false, rung: 3, reason: e instanceof Error ? e.message : String(e) }
  } finally {
    await sink.close()
  }
}
