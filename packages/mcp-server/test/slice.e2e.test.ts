// WP 1.0 proof without a model: through the MCP server, open a project at fixtures/out/slice,
// add a title saying Hello in title-center, render a draft. The MP4 is probed with ffprobe and
// one frame is decoded to check the title is drawn inside the title-center slot. Then
// render_probe reports the machine. Needs Chrome and ffmpeg.
import { execSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { findFfmpeg, findFfprobe, probeMedia, outputSize } from '@oratostudio/render-host'
import { resolveScene, validateScene } from '@oratostudio/scene-schema'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, type OratostudioServer } from '../src/index.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const projectDir = join(repoRoot, 'fixtures', 'out', 'slice')

let srv: OratostudioServer
let client: Client
let tmp: string

type ToolResult = { isError?: boolean; content: Array<{ type: string; text?: string }> }

async function call(name: string, args: Record<string, unknown> = {}) {
  const r = (await client.callTool({ name, arguments: args })) as ToolResult
  const text = r.content.map((c) => c.text ?? '').join('\n')
  return {
    ok: !r.isError,
    text,
    json: r.isError ? null : (JSON.parse(text) as Record<string, unknown>),
  }
}

beforeAll(async () => {
  execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
  rmSync(projectDir, { recursive: true, force: true })
  tmp = mkdtempSync(join(tmpdir(), 'oratostudio-slice-'))
  srv = createServer()
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await srv.server.connect(serverSide)
  client = new Client({ name: 'slice', version: '0' })
  await client.connect(clientSide)
})

afterAll(async () => {
  await client.close()
  await srv.close()
  rmSync(tmp, { recursive: true, force: true })
})

describe('thin vertical slice', () => {
  let renderPath = ''

  it('open a project at fixtures/out/slice, add a title saying Hello, render a draft', async () => {
    const open = await call('project_open', {
      path: projectDir,
      create: { name: 'Slice', duration: 3 },
    })
    expect(open.ok, open.text).toBe(true)

    const add = await call('element_add', {
      element: { type: 'text', text: 'Hello', role: 'title', placement: { slot: 'title-center' } },
    })
    expect(add.ok, add.text).toBe(true)
    expect(add.json).toMatchObject({ id: 't1', slot: 'title-center' })

    const render = await call('render_video', { quality: 'draft' })
    expect(render.ok, render.text).toBe(true)
    const r = render.json!
    console.log('render_video:', JSON.stringify(r, null, 2))
    renderPath = String(r.path)
    expect(renderPath).toBe(join(projectDir, 'renders', 'draft-0001.mp4'))
    expect(existsSync(renderPath)).toBe(true)
    expect(r).toMatchObject({
      quality: 'draft',
      width: 854,
      height: 480,
      fps: 30,
      frames: 90,
      duration: 3,
    })
    expect([1, 2, 3]).toContain(r.rung)

    const info = probeMedia(findFfprobe().path, renderPath)
    expect(info.video).toMatchObject({
      codec: 'h264',
      width: 854,
      height: 480,
      fps: 30,
      frames: 90,
    })
    expect(info.audioStreams).toBe(0)

    const meta = JSON.parse(readFileSync(join(projectDir, 'project.json'), 'utf8'))
    expect(meta.lastRender).toMatchObject({
      path: renderPath,
      quality: 'draft',
      durationSeconds: 3,
    })
  })

  it('the draft frame at 1 s shows the title inside the title-center slot', () => {
    const png = join(tmp, 'frame.png')
    execSync(
      `"${findFfmpeg().path}" -y -loglevel error -ss 1 -i "${renderPath}" -frames:v 1 "${png}"`,
    )
    const img = PNG.sync.read(readFileSync(png))
    expect([img.width, img.height]).toEqual([854, 480])

    const scene = validateScene(JSON.parse(readFileSync(join(projectDir, 'scene.json'), 'utf8')))
    const size = outputSize(1920, 1080, 'draft')
    const resolved = resolveScene({ ...scene, settings: { ...scene.settings, ...size } })
    const slot = resolved.slots['title-center']

    let inside = 0
    let outside = 0
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const i = (y * img.width + x) * 4
        const bright = img.data[i]! > 180 && img.data[i + 1]! > 180 && img.data[i + 2]! > 180
        if (!bright) continue
        const inSlot =
          x >= slot.x - 4 && x <= slot.x + slot.w + 4 && y >= slot.y - 4 && y <= slot.y + slot.h + 4
        if (inSlot) inside++
        else outside++
      }
    }
    expect(inside).toBeGreaterThan(100)
    expect(outside).toBe(0)
  })

  it('render_probe reports a GPU, a rung and writes renders/probe.json', async () => {
    const r = await call('render_probe')
    expect(r.ok, r.text).toBe(true)
    console.log('render_probe:', JSON.stringify(r.json, null, 2))
    expect(r.json).toMatchObject({ webgl: expect.stringMatching(/hardware|software/) })
    expect(String(r.json!.gpu).length).toBeGreaterThan(0)
    expect([1, 2, 3]).toContain(r.json!.rung)
    expect(existsSync(join(projectDir, 'renders', 'probe.json'))).toBe(true)
  })

  it('a second draft is numbered 0002 and a forced rung 3 still produces a file', async () => {
    const r = await call('render_video', { quality: 'draft', rung: 3 })
    expect(r.ok, r.text).toBe(true)
    expect(r.json).toMatchObject({ path: join(projectDir, 'renders', 'draft-0002.mp4'), rung: 3 })
  })
})
