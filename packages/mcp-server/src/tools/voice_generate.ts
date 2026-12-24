import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { validateScene, type AssetT } from '@oratostudio/scene-schema'
import { z } from 'zod'
import { requireProject, type Context } from '../context.js'
import { description } from '../descriptions.js'
import { guarded, ok, ToolError } from '../errors.js'
import { commit } from '../mutate.js'
import { FILES, writeAtomic } from '../project.js'
import type { VoiceProvider } from '../voice/provider.js'
import { wavDuration } from '../voice/wav.js'
import { word, wordError } from '../words.js'
import { allIds } from './element_add.js'

// voice_generate (spec 6.1, 9.3): text to a WAV in media/ and an audio asset. media/voices.json
// remembers what each file says, so the same text, voice and speed never asks the provider
// twice, also after an undo.

export const MAX_TEXT = 5000

export const voiceGenerateInput = {
  text: z.string().describe('What to say, as plain text. Punctuation makes the pauses.'),
  voice: z.string().describe('A voice name from assets://voices, such as ava.'),
  speed: z.number().optional().describe('0.5 to 2; 1 (default) is the normal speed.'),
  provider: z.string().optional().describe('Default edge-tts.'),
  id: z.string().optional().describe('Asset id. Assigned when omitted (vo1, vo2, ...).'),
}

interface VoiceRecord {
  key: string
  provider: string
  voice: string
  speed: number
  text: string
  /** File name in media/. */
  file: string
}

function readRecords(file: string): VoiceRecord[] {
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as VoiceRecord[]) : []
}

function findVoice(provider: VoiceProvider, value: string) {
  const v = value.trim().toLowerCase().replace(/\s+/g, '-')
  const found = provider.voices.find((x) => x.name === v || x.id.toLowerCase() === v)
  if (found) return found
  const names = provider.voices.map((x) => x.name)
  throw new ToolError(
    `${wordError('voice', value, names, 'voice').message.replace(/ Voices: .*$/, '')} See assets://voices for all ${names.length}.`,
  )
}

export function registerVoiceGenerate(server: McpServer, ctx: Context): void {
  server.registerTool(
    'voice_generate',
    {
      title: 'Generate a voice',
      description: description('voice_generate'),
      inputSchema: voiceGenerateInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const text = args.text.trim()
        if (!text) throw new ToolError('text: there is nothing to say. Give the words to speak.')
        if (text.length > MAX_TEXT) {
          throw new ToolError(
            `text: ${text.length} characters is over the limit of ${MAX_TEXT}. Make one voice per scene.`,
          )
        }
        const speed = args.speed ?? 1
        if (!(speed >= 0.5 && speed <= 2)) {
          throw new ToolError(
            `speed: ${speed} is outside 0.5 to 2. Nearest: ${speed < 0.5 ? 0.5 : 2}.`,
          )
        }
        const names = ctx.voices.map((p) => p.name)
        const name = word('provider', args.provider ?? names[0], names, 'provider')
        const provider = ctx.voices.find((p) => p.name === name)!
        const voice = findVoice(provider, args.voice)
        const taken = allIds(project.scene)
        if (args.id !== undefined && taken.has(args.id)) {
          throw new ToolError(
            `id: "${args.id}" is already used in this project. Choose another id or omit it.`,
          )
        }

        const media = join(project.dir, FILES.media)
        mkdirSync(media, { recursive: true })
        const index = join(media, 'voices.json')
        const records = readRecords(index)
        const key = createHash('sha256')
          .update(JSON.stringify([provider.name, voice.id, speed, text]))
          .digest('hex')
        const known = records.find((r) => r.key === key && existsSync(join(media, r.file)))
        const result = (asset: AssetT, reused: boolean) => ({
          asset,
          voice: { provider: provider.name, name: voice.name, id: voice.id, speed },
          reused,
          ...(provider.draftOnly
            ? {
                note: `${provider.name} audio is for drafts: the right to publish it is not settled. Switch the provider or use a recording before publishing.`,
              }
            : {}),
        })
        if (known && args.id === undefined) {
          const placed = project.scene.assets.find((a) => a.src === `${FILES.media}/${known.file}`)
          if (placed) return ok(result(placed, true))
        }

        // An undone voice comes back under its own id; a new number skips files already there.
        const before = known?.file.replace(/\.wav$/, '')
        let id = args.id ?? (before && !taken.has(before) ? before : undefined)
        for (let n = 1; id === undefined; n++) {
          if (!taken.has(`vo${n}`) && !existsSync(join(media, `vo${n}.wav`))) id = `vo${n}`
        }
        // The id names a file, so it is checked before anything is written.
        if (!/^[A-Za-z][\w-]*$/.test(id)) {
          throw new ToolError(
            `id: "${id}" is not an id. Start with a letter, then letters, digits, - or _.`,
          )
        }
        const file = `${id}.wav`
        const target = join(media, file)
        if (known) {
          if (known.file !== file) {
            refuseOverwrite(target, id)
            copyFileSync(join(media, known.file), target)
          }
        } else {
          refuseOverwrite(target, id)
          const partial = join(media, `${id}.partial.wav`)
          try {
            await provider.synthesize({ text, voice: voice.id, speed }, partial)
            if (wavDuration(readFileSync(partial)) <= 0)
              throw new Error('the voice came back empty.')
            renameSync(partial, target)
          } catch (e) {
            rmSync(partial, { force: true })
            throw new ToolError(`voice: ${e instanceof Error ? e.message : String(e)}`)
          }
          records.push({ key, provider: provider.name, voice: voice.id, speed, text, file })
          writeAtomic(index, JSON.stringify(records, null, 2) + '\n')
        }

        const duration = Math.round(wavDuration(readFileSync(target)) * 1000) / 1000
        const asset: AssetT = {
          id,
          kind: 'audio',
          src: `${FILES.media}/${file}`,
          meta: { duration },
        }
        const next = structuredClone(project.scene)
        next.assets.push(asset)
        const { history } = await commit(ctx, project, validateScene(next), {
          tool: 'voice_generate',
          args,
          summary: `voice "${id}" (${voice.name}, ${duration} s)`,
        })
        return ok({ ...result(asset, Boolean(known)), history })
      }),
  )
}

function refuseOverwrite(target: string, id: string): void {
  if (existsSync(target)) {
    throw new ToolError(`id: media/${id}.wav already exists. Choose another id or omit it.`)
  }
}
