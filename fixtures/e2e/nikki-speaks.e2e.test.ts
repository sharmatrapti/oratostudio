// WP 4.3 proof (D18, spec 9.3): Nikki waves and then points while a voice speaks, pauses and
// speaks again. Every frame of the scene is drawn twice at 1080p, once lip-synced and once with
// the same voice silenced. In the pauses the two are the same picture, so her mouth is still;
// while the voice is heard they differ, and only around the mouth, so switching never jumps.
// The voice is two bursts of tone made by ffmpeg, so nothing here needs the internet. Skips when
// she is not packed with speaking versions. Needs Chrome and ffmpeg.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findFfmpeg, openSession, speechInFile, type RenderSession } from '@oratostudio/render-host'
import {
  resolveScene,
  speakingActions,
  validateScene,
  type ResolvedElement,
  type SpeechRange,
} from '@oratostudio/scene-schema'
import { catalogueAsset, readCharacterFolder } from '../../packages/mcp-server/src/index.js'

const repoRoot = join(import.meta.dirname, '..', '..')
const nikkiDir = join(repoRoot, 'packages', 'assets', 'characters', 'nikki')
const outDir = join(repoRoot, 'fixtures', 'out', 'nikki-speaks')
const voice = join(outDir, 'media', 'voice.wav')
const infoFile = join(nikkiDir, 'info.json')
const actions = existsSync(infoFile) ? JSON.parse(readFileSync(infoFile, 'utf8')).actions : {}
const FPS = 30
const FRAMES = 120

describe.skipIf(speakingActions(actions).length === 0)('Nikki speaks (WP 4.3)', () => {
  let session: RenderSession | null = null
  let speech: SpeechRange[]

  beforeAll(async () => {
    mkdirSync(join(outDir, 'media'), { recursive: true })
    const r = spawnSync(
      findFfmpeg().path,
      [
        ...['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=4'],
        ...['-af', "volume='between(t,0.5,1.5)+between(t,2.2,3.4)':eval=frame", voice],
      ],
      { encoding: 'utf8', windowsHide: true },
    )
    expect(r.status, r.stderr).toBe(0)
    speech = await speechInFile(voice)
    session = await openSession({ projectDir: outDir })
  }, 120_000)
  afterAll(async () => {
    await session?.close()
  })

  function scene(heard: SpeechRange[]) {
    const entry = readCharacterFolder(nikkiDir, 'nikki')
    if (!('info' in entry)) throw new Error(entry.errors.join('; '))
    return resolveScene(
      validateScene({
        version: 1,
        settings: { aspect: '16:9', background: '#0B1021' },
        assets: [
          catalogueAsset(entry),
          {
            id: 'vo1',
            kind: 'audio',
            src: 'media/voice.wav',
            meta: { duration: 4, speech: heard },
          },
        ],
        scenes: [
          {
            id: 's1',
            duration: FRAMES / FPS,
            elements: [
              { id: 'say', type: 'audio', asset: 'vo1', timeline: { start: 0 } },
              {
                id: 'c1',
                type: 'character2d',
                asset: 'nikki',
                actions: [{ name: 'wave' }, { name: 'point' }],
                lipsync: 'say',
                timeline: { start: 0, duration: 'until end' },
                placement: { slot: 'character-left' },
              },
            ],
          },
        ],
      }),
    )
  }

  let el: ResolvedElement
  /** Her box in every frame, as RGBA rows. */
  async function draw(heard: SpeechRange[]): Promise<PNG[]> {
    const resolved = scene(heard)
    el = resolved.scenes[0]!.elements.find((e) => e.id === 'c1')!
    await session!.load(resolved)
    const frames: PNG[] = []
    for (let n = 0; n < FRAMES; n++) {
      const b64 = await session!.page.evaluate(
        async (t) => {
          await window.renderer.seek(t)
          return window.renderer.captureBase64()
        },
        (n + 0.5) / FPS,
      )
      const full = PNG.sync.read(Buffer.from(b64, 'base64'))
      const [x, y] = [Math.floor(el.box.x), Math.floor(el.box.y)]
      const w = Math.min(full.width - x, Math.ceil(el.box.w))
      const h = Math.min(full.height - y, Math.ceil(el.box.h))
      const cut = new PNG({ width: w, height: h })
      PNG.bitblt(full, cut, x, y, w, h, 0, 0)
      frames.push(cut)
    }
    return frames
  }

  it('the voice is found where it sounds', () => {
    expect(speech).toHaveLength(2)
    for (const [i, [a, b]] of [
      [0.5, 1.5],
      [2.2, 3.4],
    ].entries()) {
      expect(Math.abs(speech[i]![0] - a!)).toBeLessThan(0.04)
      expect(Math.abs(speech[i]![1] - b!)).toBeLessThan(0.04)
    }
  })

  it('her mouth moves only while the voice is heard, and nothing else changes', async () => {
    const silent = await draw([])
    const spoken = await draw(speech)
    let moved = 0
    let heardFrames = 0
    let outsideWorst = 0
    for (let n = 0; n < FRAMES; n++) {
      const t = (n + 0.5) / FPS
      const heard = speech.some(([a, b]) => t >= a && t < b)
      const [a, b] = [silent[n]!, spoken[n]!]
      if (!heard) {
        expect(a.data.equals(b.data), `frame ${n}, in a pause, is the still-mouthed one`).toBe(true)
        continue
      }
      heardFrames++
      // The mouth sits at 49% across and 28% down her frame; the head sways a little about it.
      let mouth = 0
      let outside = 0
      let count = 0
      for (let y = 0; y < a.height; y++) {
        for (let x = 0; x < a.width; x++) {
          const i = (y * a.width + x) * 4
          const d =
            Math.abs(a.data[i]! - b.data[i]!) +
            Math.abs(a.data[i + 1]! - b.data[i + 1]!) +
            Math.abs(a.data[i + 2]! - b.data[i + 2]!)
          const inMouth =
            Math.abs(x / a.width - 0.49) < 0.075 && Math.abs(y / a.height - 0.28) < 0.06
          if (inMouth) mouth += d > 60 ? 1 : 0
          else {
            outside += d / 3
            count++
          }
        }
      }
      if (mouth > 100) moved++
      outsideWorst = Math.max(outsideWorst, outside / count)
    }
    const summary = { heardFrames, moved, pauseFrames: FRAMES - heardFrames, outsideWorst }
    writeFileSync(join(outDir, 'measure.json'), JSON.stringify(summary, null, 2) + '\n')
    writeFileSync(join(outDir, 'speaking.png'), PNG.sync.write(spoken[25]!))
    writeFileSync(join(outDir, 'pause.png'), PNG.sync.write(spoken[55]!))
    console.log(JSON.stringify(summary))
    // The smile is one of the shapes she passes through, so a few heard frames look the same.
    expect(moved / heardFrames).toBeGreaterThan(0.7)
    // Away from the mouth only the video's own compression differs: under one level in 255.
    expect(outsideWorst).toBeLessThan(1)
  }, 240_000)
})
