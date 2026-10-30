// Shared test harness: a fixture project (the ten-edit start scene plus an outro scene, its
// media, and an incoming/ folder for media_import) and an in-memory MCP client.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer, type Host, type OratostudioServer } from '../src/index.js'

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
export const fixtures = join(repoRoot, 'fixtures')

/** A fresh copy of the example project in a temp folder; returns its path. */
export function makeFixtureProject(prefix = 'oratostudio-contract-'): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  const dir = join(root, 'project')
  for (const sub of ['media', 'renders', 'history', 'incoming'])
    mkdirSync(join(dir, sub), { recursive: true })
  const scene = JSON.parse(readFileSync(join(fixtures, 'scenes', 'ten-edits-start.json'), 'utf8'))
  scene.scenes.push({
    id: 's2',
    name: 'Outro',
    duration: 3,
    elements: [
      {
        id: 'thanks',
        type: 'text',
        text: 'Thanks for watching',
        role: 'title',
        timeline: { start: 0, duration: 'until end' },
        placement: { slot: 'title-center' },
      },
    ],
  })
  writeFileSync(join(dir, 'scene.json'), JSON.stringify(scene, null, 2) + '\n')
  for (const f of ['logo.png', 'background.png', 'voice.wav']) {
    copyFileSync(join(fixtures, 'media', f), join(dir, 'media', f))
  }
  copyFileSync(join(fixtures, 'media', 'voice.wav'), join(dir, 'incoming', 'music.wav'))
  copyFileSync(join(fixtures, 'media', 'logo.png'), join(dir, 'incoming', 'badge.png'))
  return dir
}

export interface ToolCall {
  ok: boolean
  text: string
  json: Record<string, unknown> | null
  images: { data: string; mimeType: string }[]
}

type Raw = {
  isError?: boolean
  content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>
}

export interface Harness {
  srv: OratostudioServer
  client: Client
  call(name: string, args?: Record<string, unknown>): Promise<ToolCall>
  close(): Promise<void>
}

export async function connect(host: Host): Promise<Harness> {
  const srv = createServer({ host })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await srv.server.connect(serverSide)
  const client = new Client({ name: 'test', version: '0' })
  await client.connect(clientSide)
  return {
    srv,
    client,
    async call(name, args = {}) {
      const r = (await client.callTool({ name, arguments: args })) as Raw
      const text = r.content
        .filter((c) => c.type === 'text')
        .map((c) => c.text ?? '')
        .join('\n')
      const images = r.content
        .filter((c) => c.type === 'image')
        .map((c) => ({ data: c.data ?? '', mimeType: c.mimeType ?? '' }))
      let json: Record<string, unknown> | null = null
      if (!r.isError) {
        try {
          json = JSON.parse(text) as Record<string, unknown>
        } catch {
          json = null
        }
      }
      return { ok: !r.isError, text, json, images }
    },
    async close() {
      await client.close()
      await srv.close()
    },
  }
}
