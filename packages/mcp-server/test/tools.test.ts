// Tool contracts (spec section 10) on the SDK's in-memory transport, no browser: project_open
// creates and reopens; element_add accepts the description's examples and rejects malformed
// calls with a message naming the field and a nearest value; render tools refuse without a
// project. render_video and render_probe with a browser are in slice.e2e.test.ts; the full
// contract (every description example, malformed calls, history) is in contract.test.ts.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, MockHost, type OratostudioServer } from '../src/index.js'

let dir: string
let srv: OratostudioServer
let client: Client

type ToolResult = { isError?: boolean; content: Array<{ type: string; text?: string }> }

async function call(
  name: string,
  args: Record<string, unknown> = {},
): Promise<{
  ok: boolean
  text: string
  json: Record<string, unknown> | null
}> {
  const r = (await client.callTool({ name, arguments: args })) as ToolResult
  const text = r.content.map((c) => c.text ?? '').join('\n')
  let json: Record<string, unknown> | null = null
  if (!r.isError) {
    try {
      json = JSON.parse(text) as Record<string, unknown>
    } catch {
      json = null
    }
  }
  return { ok: !r.isError, text, json }
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'oratostudio-tools-'))
  srv = createServer({ host: new MockHost() })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await srv.server.connect(serverSide)
  client = new Client({ name: 'test', version: '0' })
  await client.connect(clientSide)
})

afterAll(async () => {
  await client.close()
  await srv.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('tool list', () => {
  it('registers the 14 M1 tools, character_add and voice_generate with descriptions carrying examples', async () => {
    const { tools } = await client.listTools()
    const names = tools.map((t) => t.name).sort()
    expect(names).toEqual([
      'character_add',
      'element_add',
      'element_edit',
      'element_remove',
      'history',
      'layout_report',
      'media_import',
      'project_open',
      'project_settings',
      'render_contact_sheet',
      'render_frame',
      'render_probe',
      'render_video',
      'scene_add',
      'scene_edit',
      'voice_generate',
    ])
    for (const t of tools) expect(t.description).toMatch(/User says: .* -> \w+ \{/)
  })
})

describe('render tools without a project', () => {
  it('render_video refuses with a pointer to project_open', async () => {
    const r = await call('render_video', { quality: 'draft' })
    expect(r.ok).toBe(false)
    expect(r.text).toMatch(/no project is open. Call project_open first/)
  })
})

describe('project_open', () => {
  it('refuses a folder without scene.json unless create is given', async () => {
    const r = await call('project_open', { path: join(dir, 'slice') })
    expect(r.ok).toBe(false)
    expect(r.text).toMatch(/path: no scene\.json/)
  })

  it('creates a project and reports its summary', async () => {
    const r = await call('project_open', {
      path: join(dir, 'slice'),
      create: { name: 'Slice', duration: 4 },
    })
    expect(r.ok, r.text).toBe(true)
    expect(r.json).toMatchObject({
      created: true,
      name: 'Slice',
      duration: 4,
      settings: { width: 1920, height: 1080, fps: 30 },
      scenes: [{ id: 's1', elements: [] }],
    })
    expect(existsSync(join(dir, 'slice', 'history', '0001.json'))).toBe(true)
  })

  it('rejects a bad aspect word with the nearest value', async () => {
    const r = await call('project_open', { path: join(dir, 'bad'), create: { aspect: '16x9' } })
    expect(r.ok).toBe(false)
    expect(r.text).toMatch(/create\.aspect: "16x9" is not an aspect\. Did you mean "16:9"/)
    expect(existsSync(join(dir, 'bad', 'scene.json'))).toBe(false)
  })
})

describe('element_add', () => {
  it('adds a title in title-center with defaults filled and a snapshot written', async () => {
    const r = await call('element_add', {
      element: { type: 'text', text: 'Hello', role: 'title', placement: { slot: 'title-center' } },
    })
    expect(r.ok, r.text).toBe(true)
    expect(r.json).toMatchObject({
      id: 't1',
      scene: 's1',
      type: 'text',
      slot: 'title-center',
      start: 0,
      end: 4,
      text: { lines: 1, overflow: false },
      history: 2,
    })
    const saved = JSON.parse(readFileSync(join(dir, 'slice', 'scene.json'), 'utf8'))
    expect(saved.scenes[0].elements[0]).toMatchObject({
      id: 't1',
      text: 'Hello',
      timeline: { start: 0, duration: 'until end' },
    })
    expect(existsSync(join(dir, 'slice', 'history', '0002.json'))).toBe(true)
  })

  it('runs the second example from its description (subtitle, muted, from 1 s)', async () => {
    const r = await call('element_add', {
      element: {
        type: 'text',
        text: 'A small studio',
        role: 'subtitle',
        color: 'muted',
        timeline: { start: 1 },
        placement: { slot: 'lower-third' },
      },
    })
    expect(r.ok, r.text).toBe(true)
    expect(r.json).toMatchObject({ id: 't2', slot: 'lower-third', start: 1, end: 4 })
  })

  it('rejects an unknown slot with the nearest slot name', async () => {
    const r = await call('element_add', {
      element: { type: 'text', text: 'x', placement: { slot: 'bottom' } },
    })
    expect(r.ok).toBe(false)
    expect(r.text).toMatch(
      /element\.placement\.slot: slot "bottom" unknown; did you mean "lower-third"/,
    )
  })

  it('rejects an unknown element type, an unknown scene, a missing placement and empty text', async () => {
    const type = await call('element_add', { element: { type: 'txt', text: 'x' } })
    expect(type.ok).toBe(false)
    expect(type.text).toMatch(/element\.type: "txt" is not an element type\. Did you mean "text"/)

    const scene = await call('element_add', {
      scene: 's2',
      element: { type: 'text', text: 'x', placement: { slot: 'title-top' } },
    })
    expect(scene.ok).toBe(false)
    expect(scene.text).toMatch(/scene: "s2" is not a scene id\. Did you mean "s1"/)

    const placement = await call('element_add', { element: { type: 'text', text: 'x' } })
    expect(placement.ok).toBe(false)
    expect(placement.text).toMatch(/element\.placement: required\. Give a slot/)

    const empty = await call('element_add', {
      element: { type: 'text', text: '', placement: { slot: 'title-top' } },
    })
    expect(empty.ok).toBe(false)
    expect(empty.text).toMatch(/element\.text: text must not be empty/)
  })

  it('rejects a timing reference to an unknown id, naming the nearest', async () => {
    const r = await call('element_add', {
      element: {
        type: 'text',
        text: 'later',
        timeline: { start: 'after t9' },
        placement: { slot: 'caption' },
      },
    })
    expect(r.ok).toBe(false)
    expect(r.text).toMatch(/unknown id "t9"/)
    expect(r.text).toMatch(/did you mean "t1"|did you mean "t2"/)
  })

  it('reopening the project shows both elements', async () => {
    const r = await call('project_open', { path: join(dir, 'slice') })
    expect(r.ok, r.text).toBe(true)
    expect(r.json).toMatchObject({ created: false, scenes: [{ elements: ['t1', 't2'] }] })
  })
})
