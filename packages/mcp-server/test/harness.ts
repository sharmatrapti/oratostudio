// Shared test harness: a fixture project (the ten-edit start scene plus an outro scene with
// the synthetic character, its media, and an incoming/ folder for media_import), a character
// catalogue beside it (Nikki-shaped info.json), and an in-memory MCP client.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { CHARACTER } from '../../../scripts/fixture-character.mjs'
import {
  createServer,
  characterMeta,
  type Host,
  type OratostudioServer,
  type VoiceProvider,
  type VoiceRequest,
} from '../src/index.js'

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
export const fixtures = join(repoRoot, 'fixtures')
const gen = join(fixtures, 'media', 'gen')

/** The catalogue folder made beside a fixture project. */
export function catalogueDir(projectDir: string): string {
  return join(dirname(projectDir), 'characters')
}

/** Copy the generated character video (and mask) when it exists, else write an empty stub. */
function characterFiles(dest: string): void {
  mkdirSync(dest, { recursive: true })
  for (const [from, to] of [
    [CHARACTER.file, 'high.webm'],
    [CHARACTER.maskFile, 'high.mask.webm'],
  ] as const) {
    const src = join(gen, from)
    if (existsSync(src)) copyFileSync(src, join(dest, to))
    else writeFileSync(join(dest, to), '')
  }
}

/**
 * A fresh copy of the example project in a temp folder; returns its path. Beside it,
 * `characters/nikki` is a catalogue entry for character_add, and `incoming/synth` a character
 * folder for media_import. The outro scene holds the synthetic character `c1`.
 */
export function makeFixtureProject(prefix = 'oratostudio-contract-'): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  const dir = join(root, 'project')
  for (const sub of ['media', 'renders', 'history', 'incoming'])
    mkdirSync(join(dir, sub), { recursive: true })
  const scene = JSON.parse(readFileSync(join(fixtures, 'scenes', 'ten-edits-start.json'), 'utf8'))
  scene.assets.push({
    id: 'synth',
    kind: 'character2d',
    src: 'media/synth/high.webm',
    meta: characterMeta(CHARACTER.info),
  })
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
      {
        id: 'c1',
        type: 'character2d',
        asset: 'synth',
        actions: [{ name: 'idle' }],
        timeline: { start: 0, duration: 'until end' },
        placement: { slot: 'character-left' },
      },
    ],
  })
  writeFileSync(join(dir, 'scene.json'), JSON.stringify(scene, null, 2) + '\n')
  for (const f of ['logo.png', 'background.png', 'voice.wav']) {
    copyFileSync(join(fixtures, 'media', f), join(dir, 'media', f))
  }
  copyFileSync(join(fixtures, 'media', 'voice.wav'), join(dir, 'incoming', 'music.wav'))
  copyFileSync(join(fixtures, 'media', 'logo.png'), join(dir, 'incoming', 'badge.png'))
  // The synthetic character: in the project for c1, and in incoming/ for media_import.
  characterFiles(join(dir, 'media', 'synth'))
  characterFiles(join(dir, 'incoming', 'robot'))
  writeFileSync(
    join(dir, 'incoming', 'robot', 'info.json'),
    JSON.stringify({ ...CHARACTER.info, name: 'robot' }, null, 2) + '\n',
  )
  // The catalogue: Nikki's info.json shape with stub videos.
  const nikki = join(catalogueDir(dir), 'nikki')
  characterFiles(nikki)
  copyFileSync(join(fixtures, 'characters', 'nikki-shaped', 'info.json'), join(nikki, 'info.json'))
  return dir
}

/** A mono 16-bit WAV of silence. */
export function silentWav(seconds: number, rate = 8000): Buffer {
  const data = Math.round(seconds * rate) * 2
  const b = Buffer.alloc(44 + data)
  b.write('RIFF', 0, 'latin1')
  b.writeUInt32LE(36 + data, 4)
  b.write('WAVEfmt ', 8, 'latin1')
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36, 'latin1')
  b.writeUInt32LE(data, 40)
  return b
}

/** A voice provider that stays offline: 0.1 s of silence per character, every request kept. */
export function fakeVoices(): VoiceProvider & { requests: VoiceRequest[]; fail: string | null } {
  const voice = (name: string, id: string) => ({
    name,
    id,
    locale: id.slice(0, 5),
    gender: 'female',
    style: 'Test',
  })
  return {
    name: 'fake',
    draftOnly: true,
    voices: [
      voice('ava', 'en-US-AvaNeural'),
      voice('neerja-expressive', 'en-IN-NeerjaExpressiveNeural'),
    ],
    requests: [],
    fail: null,
    async synthesize(request, file) {
      this.requests.push(request)
      if (this.fail) {
        writeFileSync(file, 'half a file')
        throw new Error(this.fail)
      }
      writeFileSync(file, silentWav(request.text.length / 10))
    },
  }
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

export async function connect(
  host: Host,
  opts: { charactersDir?: string; voices?: VoiceProvider[] } = {},
): Promise<Harness> {
  const srv = createServer({ host, voices: [fakeVoices()], ...opts })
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
