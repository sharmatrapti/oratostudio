// WP 1.8, Milestone 1 acceptance: doc 01's M0 test video (1080p, a text element, a background,
// imported audio) made and rendered end to end through the MCP server, with tool calls only.
// The final MP4 is probed (size, codecs, both streams the scene's length within one frame),
// its loudness measured, and its frame at 2 s compared with render_frame at the same time,
// so what the preview shows is what the video holds. Numbers go to fixtures/out/m0/m0.json.
import { execFileSync, execSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findFfmpeg, findFfprobe, measureLoudness, probeMedia } from '@oratostudio/render-host'
import { RenderHost } from '../../packages/mcp-server/src/index.js'
import {
  connect,
  fixtures,
  repoRoot,
  type Harness,
} from '../../packages/mcp-server/test/harness.js'

const outDir = join(fixtures, 'out', 'm0')
const projectDir = join(outDir, 'project')
const record: Record<string, unknown> = {}
let h: Harness

async function call(tool: string, args: Record<string, unknown>) {
  const r = await h.call(tool, args)
  expect(r.ok, `${tool} ${JSON.stringify(args)} -> ${r.text}`).toBe(true)
  return r
}

function streamDurations(file: string): { video: number; audio: number } {
  const out = execFileSync(
    findFfprobe().path,
    ['-v', 'error', '-show_entries', 'stream=codec_type,duration', '-of', 'json', file],
    { encoding: 'utf8' },
  )
  const streams = (JSON.parse(out) as { streams: { codec_type: string; duration: string }[] })
    .streams
  const d = (kind: string) => Number(streams.find((s) => s.codec_type === kind)?.duration)
  return { video: d('video'), audio: d('audio') }
}

beforeAll(async () => {
  execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  h = await connect(new RenderHost())
})

afterAll(async () => {
  writeFileSync(join(outDir, 'm0.json'), JSON.stringify(record, null, 2) + '\n')
  console.log('M0', record)
  await h?.close()
})

describe('M0 test video through the MCP server', () => {
  let renderPath = ''
  let duration = 0

  it('is made with tool calls only and lays out with zero issues', async () => {
    await call('project_open', { path: projectDir, create: { name: 'M0' } })
    const media = join(fixtures, 'media')
    await call('media_import', { path: join(media, 'background.png') })
    await call('media_import', { path: join(media, 'logo.png') })
    await call('media_import', { path: join(media, 'voice.wav') })
    await call('element_add', {
      element: { id: 'vo1', type: 'audio', asset: 'voice', timeline: { start: 0.3 } },
    })
    // The scene ends with its last timed element: the voice.
    await call('scene_edit', { id: 's1', duration: 'auto' })
    await call('element_add', {
      element: {
        id: 'bg1',
        type: 'image',
        asset: 'background',
        placement: { slot: 'full-bleed' },
        fit: 'cover',
      },
    })
    await call('element_add', {
      element: {
        id: 't1',
        type: 'text',
        text: 'Welcome to Oratostudio',
        role: 'title',
        timeline: { start: 0.3, duration: 'match vo1' },
        placement: { slot: 'title-top' },
        animations: [
          {
            type: 'in',
            preset: 'slide-top',
            duration: 0.6,
            split: { by: 'word', stagger: 0.08 },
          },
        ],
      },
    })
    await call('element_add', {
      element: {
        id: 'sub1',
        type: 'text',
        text: 'You say the scene, and the video is made.',
        role: 'subtitle',
        color: 'muted',
        timeline: { start: 'with t1 +0.5' },
        placement: { slot: 'title-center' },
        animations: [{ type: 'in', preset: 'fade', duration: 0.5 }],
      },
    })
    await call('element_add', {
      element: {
        id: 'logo1',
        type: 'image',
        asset: 'logo',
        placement: { slot: 'corner-tl' },
        animations: [{ type: 'in', preset: 'scale-up-back', duration: 0.5 }],
      },
    })
    const report = await call('layout_report', {})
    expect((report.json as { issues: unknown[] }).issues).toEqual([])
    const resolved = await h.srv.ctx.host.resolve(h.srv.ctx.project!.scene, projectDir)
    duration = resolved.duration
    // The voice (5.832 s from 0.3 s) sets the length through "auto" and "match vo1".
    expect(duration).toBeCloseTo(6.132, 2)
  })

  it('render_probe reports a real GPU and hardware H.264 encode', async () => {
    const t0 = performance.now()
    const r = await call('render_probe', {})
    const p = r.json as {
      gpu: string
      webgl: string
      hwEncode: boolean
      rung: number
      nvenc: boolean
    }
    record.probe = { ms: Math.round(performance.now() - t0), ...p }
    expect(p.webgl).toBe('hardware')
    expect(p.hwEncode).toBe(true)
  })

  it('renders the final 1080p MP4 with sound, both streams the scene length', async () => {
    const t0 = performance.now()
    const r = await call('render_video', { quality: 'final' })
    const wallMs = Math.round(performance.now() - t0)
    const json = r.json as Record<string, unknown>
    renderPath = String(json.path)
    record.render = { ...json, wallMs, realTimeFactor: +(duration / (wallMs / 1000)).toFixed(2) }

    const info = probeMedia(findFfprobe().path, renderPath)
    expect(info.video).toMatchObject({ codec: 'h264', width: 1920, height: 1080, fps: 30 })
    expect(info.audioStreams).toBe(1)
    const d = streamDurations(renderPath)
    record.streams = d
    expect(Math.abs(d.video - duration)).toBeLessThanOrEqual(1 / 30)
    expect(Math.abs(d.audio - d.video)).toBeLessThanOrEqual(1 / 30)

    const loud = await measureLoudness(findFfmpeg().path, renderPath)
    record.loudness = loud
    expect(Math.abs(loud.integrated - -23)).toBeLessThan(0.5)
  })

  it('the video frame at 2 s matches render_frame at 2 s', async () => {
    const frameFile = join(outDir, 'video-2s.png')
    execSync(
      `"${findFfmpeg().path}" -y -loglevel error -ss 2 -i "${renderPath}" -frames:v 1 "${frameFile}"`,
    )
    const video = PNG.sync.read(readFileSync(frameFile))
    const r = await call('render_frame', { t: 2, width: 1920 })
    const previewFile = join(outDir, 'preview-2s.png')
    writeFileSync(previewFile, Buffer.from(r.images[0]!.data, 'base64'))
    const preview = PNG.sync.read(readFileSync(previewFile))
    expect([video.width, video.height]).toEqual([1920, 1080])
    // H.264 changes pixels a little everywhere; a wrong frame or layout changes many a lot.
    const diff = pixelmatch(video.data, preview.data, null, 1920, 1080, { threshold: 0.1 })
    const share = diff / (1920 * 1080)
    record.videoVsPreviewDiffShare = +share.toFixed(5)
    expect(share).toBeLessThan(0.01)
  })

  it('a 10 s 1080p30 final render finishes faster than real time', async () => {
    await call('scene_edit', { id: 's1', duration: 10 })
    const t0 = performance.now()
    const r = await call('render_video', { quality: 'final' })
    const wallMs = Math.round(performance.now() - t0)
    const json = r.json as { duration: number; renderSeconds: number; rung: number }
    record.render10s = { ...json, wallMs, wallRealTimeFactor: +(10 / (wallMs / 1000)).toFixed(2) }
    expect(json.duration).toBe(10)
    expect(wallMs).toBeLessThan(10_000)
  })
})
