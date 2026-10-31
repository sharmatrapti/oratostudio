// WP 1.7 proof: previews through the MCP tools on the dev laptop. The page holds the scene at
// the project size and keeps it between previews, so a warm render_frame is a seek, a scale
// and a PNG encode (under 1 s) and a contact sheet is a seek per tile (under 5 s). A preview at
// full width is the stage itself, pixel for pixel, so what Claude sees is what the render draws.
// The timings go to fixtures/out/previews/timings.json and into docs/04.
import { execSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { previewFrame, type Renderer } from '@oratostudio/render-host'
import { RenderHost } from '../src/index.js'
import { connect, fixtures, makeFixtureProject, repoRoot, type Harness } from './harness.js'

declare const window: { renderer: Renderer }

let h: Harness
let dir: string
const outDir = join(fixtures, 'out', 'previews')
const timings: Record<string, unknown> = {}

function png(data: string): PNG {
  return PNG.sync.read(Buffer.from(data, 'base64'))
}

async function timedCall(tool: string, args: Record<string, unknown>) {
  const t0 = performance.now()
  const r = await h.call(tool, args)
  const ms = Math.round(performance.now() - t0)
  expect(r.ok, r.text).toBe(true)
  return { r, ms }
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!

beforeAll(async () => {
  execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
  mkdirSync(outDir, { recursive: true })
  dir = makeFixtureProject('oratostudio-previews-')
  h = await connect(new RenderHost())
  const t0 = performance.now()
  const r = await h.call('project_open', { path: dir })
  expect(r.ok, r.text).toBe(true)
  timings.projectOpenMs = Math.round(performance.now() - t0)
})

afterAll(async () => {
  writeFileSync(join(outDir, 'timings.json'), JSON.stringify(timings, null, 2) + '\n')
  console.log('preview timings', timings)
  await h?.close()
})

describe('previews (WP 1.7)', () => {
  it('the first render_frame loads the scene; the next ones reuse it', async () => {
    const first = await timedCall('render_frame', { t: 1 })
    timings.firstFrameMs = first.ms
    writeFileSync(join(outDir, 'frame.png'), Buffer.from(first.r.images[0]!.data, 'base64'))
    const session = await h.srv.ctx.host.session(dir)
    const resolved = await h.srv.ctx.host.resolve(h.srv.ctx.project!.scene, dir)
    const again = await previewFrame(session, resolved, { t: 1.5, width: 960 })
    expect(again.timing.loaded).toBe(false)
  })

  it('a warm render_frame takes under 1 s', async () => {
    const ms: number[] = []
    for (const t of [0.2, 0.9, 1.6, 2.3, 3.1, 3.8, 4.5, 5.2, 5.9, 6.6]) {
      ms.push((await timedCall('render_frame', { t })).ms)
    }
    const overlay = await timedCall('render_frame', { t: 1, overlay: true })
    writeFileSync(
      join(outDir, 'frame-overlay.png'),
      Buffer.from(overlay.r.images[0]!.data, 'base64'),
    )
    timings.warmFrameMs = { median: median(ms), max: Math.max(...ms), runs: ms.length }
    timings.warmFrameOverlayMs = overlay.ms
    expect(Math.max(...ms)).toBeLessThan(1000)
    expect(overlay.ms).toBeLessThan(1000)
  })

  it('the first preview after an edit reloads, then it is warm again', async () => {
    const edit = await h.call('element_edit', { id: 'title', size: 'larger' })
    expect(edit.ok, edit.text).toBe(true)
    const after = await timedCall('render_frame', { t: 1 })
    const warm = await timedCall('render_frame', { t: 1.2 })
    timings.frameAfterEditMs = after.ms
    timings.frameWarmAfterEditMs = warm.ms
    expect(after.ms).toBeLessThan(1000)
    expect(warm.ms).toBeLessThan(1000)
  })

  it('a contact sheet takes under 5 s', async () => {
    const ms: number[] = []
    let last = ''
    for (let i = 0; i < 3; i++) {
      const s = await timedCall('render_contact_sheet', {})
      ms.push(s.ms)
      last = s.r.images[0]!.data
    }
    writeFileSync(join(outDir, 'sheet-12.png'), Buffer.from(last, 'base64'))
    const big = await timedCall('render_contact_sheet', { count: 48, overlay: true })
    writeFileSync(
      join(outDir, 'sheet-48-overlay.png'),
      Buffer.from(big.r.images[0]!.data, 'base64'),
    )
    timings.sheet12Ms = { median: median(ms), max: Math.max(...ms), runs: ms.length }
    timings.sheet48OverlayMs = big.ms
    expect(Math.max(...ms)).toBeLessThan(5000)
    expect(big.ms).toBeLessThan(5000)
  })

  it('a preview at the project width is the stage, pixel for pixel', async () => {
    const { r } = await timedCall('render_frame', { t: 1.4, width: 1920 })
    const shot = png(r.images[0]!.data)
    expect([shot.width, shot.height]).toEqual([1920, 1080])
    const session = await h.srv.ctx.host.session(dir)
    const stage = await session.page.evaluate(async () => {
      await window.renderer.seek(1.4)
      return window.renderer.captureBase64()
    })
    const ref = png(stage)
    const diff = pixelmatch(shot.data, ref.data, undefined, 1920, 1080, { threshold: 0 })
    expect(diff).toBe(0)
  })
})
