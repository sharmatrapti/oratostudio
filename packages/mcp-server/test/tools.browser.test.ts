// WP 1.6 proof, browser half: the examples of render_frame, render_contact_sheet,
// media_import and render_probe execute on a real page; previews come back as PNG image
// content of the right size; and a test crashes the page process in the middle of a call,
// after which the next render_frame succeeds on an automatically relaunched browser (spec 6.4).
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { examples, RenderHost } from '../src/index.js'
import { connect, fixtures, makeFixtureProject, repoRoot, type Harness } from './harness.js'

let h: Harness
let dir: string
const outDir = join(fixtures, 'out', 'tools')

function png(data: string): PNG {
  return PNG.sync.read(Buffer.from(data, 'base64'))
}

beforeAll(async () => {
  execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
  mkdirSync(outDir, { recursive: true })
  dir = makeFixtureProject('oratostudio-browser-')
  h = await connect(new RenderHost())
  const r = await h.call('project_open', { path: dir })
  expect(r.ok, r.text).toBe(true)
})

afterAll(async () => {
  await h?.close()
})

describe('description examples that need the page or ffprobe', () => {
  for (const tool of ['render_frame', 'render_contact_sheet', 'media_import', 'render_probe']) {
    it(
      tool,
      async () => {
        for (const ex of examples(tool)) {
          const r = await h.call(ex.tool, ex.args)
          expect(r.ok, `"${ex.says}" -> ${r.text}`).toBe(true)
          if (tool.startsWith('render_frame') || tool === 'render_contact_sheet') {
            expect(r.images).toHaveLength(1)
            expect(r.images[0]!.mimeType).toBe('image/png')
            const name = `${tool}-${examples(tool).indexOf(ex)}.png`
            writeFileSync(join(outDir, name), Buffer.from(r.images[0]!.data, 'base64'))
          }
        }
      },
      120_000,
    )
  }
})

describe('previews', () => {
  it('render_frame returns a PNG at the asked width and a summary of the moment', async () => {
    const r = await h.call('render_frame', { t: 1, width: 640, overlay: true })
    expect(r.ok, r.text).toBe(true)
    const img = png(r.images[0]!.data)
    expect([img.width, img.height]).toEqual([640, 360])
    const summary = JSON.parse(r.text) as Record<string, unknown>
    expect(summary).toMatchObject({ t: 1, scene: 's1', width: 640, height: 360, overlay: true })
  })

  it('render_contact_sheet tiles the frames with their stamps', async () => {
    const r = await h.call('render_contact_sheet', { count: 8, width: 240 })
    expect(r.ok, r.text).toBe(true)
    const summary = JSON.parse(r.text) as {
      columns: number
      frames: { t: number; label: string }[]
    }
    expect(summary.columns).toBe(4)
    expect(summary.frames).toHaveLength(8)
    expect(summary.frames.at(-1)!.label).toMatch(/^s2 · /)
    const img = png(r.images[0]!.data)
    // 4 x 2 tiles of 240 x 136 with a small gap around each.
    expect(img.width).toBeGreaterThan(4 * 240)
    expect(img.height).toBeGreaterThan(2 * 136)
  })

  it('media_import probes a video with sound and an alpha WebM', async () => {
    const gen = join(fixtures, 'media', 'gen')
    if (existsSync(join(gen, 'beep.mp4'))) {
      const r = await h.call('media_import', { path: join(gen, 'beep.mp4'), id: 'beep' })
      expect(r.ok, r.text).toBe(true)
      expect(r.json).toMatchObject({
        asset: {
          id: 'beep',
          kind: 'video',
          src: 'media/beep.mp4',
          meta: { width: 640, height: 360, hasAudio: true },
        },
      })
    }
    if (existsSync(join(gen, 'alphabox.webm'))) {
      const r = await h.call('media_import', { path: join(gen, 'alphabox.webm') })
      expect(r.ok, r.text).toBe(true)
      expect(r.json).toMatchObject({
        asset: { id: 'alphabox', kind: 'video', meta: { hasAlpha: true, hasAudio: false } },
      })
    }
    const r = await h.call('media_import', { path: 'incoming/music.wav' })
    // The examples already imported music.wav as "music", so this import gets the next free id.
    expect(r.json).toMatchObject({ asset: { id: 'music2', kind: 'audio' } })
  })
})

describe('crash recovery (spec 6.4)', () => {
  it('a page crash mid-call fails that call, and the next render_frame relaunches and succeeds', async () => {
    const host = h.srv.ctx.host
    const before = host.launches
    const session = await host.session(dir)
    // A long call in flight: an 11 s final render at 1080p (a few seconds of frame loop).
    const pending = h.call('render_video', { quality: 'final' })
    await new Promise((r) => setTimeout(r, 1500))
    const cdp = await session.page.context().newCDPSession(session.page)
    // Page.crash never answers (the page is gone), so it is not awaited.
    void cdp.send('Page.crash').catch(() => {})
    const failed = await pending
    expect(failed.ok, failed.text).toBe(false)
    expect(failed.text).toMatch(/crashed|closed|disconnected|Target/)
    expect(failed.text).toMatch(/relaunched on the next call/)
    expect(failed.text).not.toMatch(/\n\s+at /)

    // No half file under a final name.
    const { readdirSync } = await import('node:fs')
    expect(readdirSync(join(dir, 'renders')).filter((f) => /^final-\d{4}\.mp4$/.test(f))).toEqual(
      [],
    )
    const next = await h.call('render_frame', { t: 2 })
    expect(next.ok, next.text).toBe(true)
    expect(png(next.images[0]!.data).width).toBe(960)
    expect(host.launches).toBe(before + 1)
  }, 120_000)
})
