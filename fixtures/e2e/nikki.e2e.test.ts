// WP 2.8 proof: Nikki, packed from her puppet into packages/assets/characters/nikki, plays
// through the character2d element in a 1080p scene: idle for two loops (8 s), then talk (6 s).
// There is no seam at the idle loop wrap (4 s), at the cut from idle to talk (8 s) or at the
// talk loop wrap (11.3 s): the frame-to-frame change across each boundary stays within four
// times the usual change inside the loop. The jacket is the brand colour through the packed
// mask, the resolver picks the mid file for a 1080p frame, the per-frame seek cost at 1080p is
// printed for docs/04, and a draft MP4 of the scene renders. Skips when Nikki is not packed.
// Needs Chrome and ffmpeg.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  openSession,
  renderVideo,
  runProbe,
  type HostProbeResult,
  type RenderSession,
} from '@oratostudio/render-host'
import {
  resolveScene,
  validateScene,
  type ResolvedElement,
  type Scene,
} from '@oratostudio/scene-schema'
import {
  catalogueAsset,
  readCharacterFolder,
  variantsFor,
} from '../../packages/mcp-server/src/index.js'

const repoRoot = join(import.meta.dirname, '..', '..')
const charactersDir = join(repoRoot, 'packages', 'assets', 'characters')
const nikkiDir = join(charactersDir, 'nikki')
const outDir = join(repoRoot, 'fixtures', 'out', 'nikki')
const packed = existsSync(join(nikkiDir, 'info.json'))
const FPS = 30
const measured: Record<string, unknown> = {}
function record(key: string, value: unknown) {
  measured[key] = value
  writeFileSync(join(outDir, 'measure.json'), JSON.stringify(measured, null, 2) + '\n')
}

let session: RenderSession | null = null
let probe: HostProbeResult
let scene: Scene
let el: ResolvedElement

function sceneJson(): Scene {
  const entry = readCharacterFolder(nikkiDir, 'nikki')
  if (!('info' in entry)) throw new Error(entry.errors.join('; '))
  const asset = catalogueAsset(entry)
  return validateScene({
    version: 1,
    settings: { aspect: '16:9', width: 1920, height: 1080, background: '#0B1021' },
    assets: [
      {
        ...asset,
        src: `nikki/${entry.video}`,
        meta: { ...asset.meta, variants: variantsFor(entry, 'nikki/') },
      },
    ],
    scenes: [
      {
        id: 's1',
        duration: 14,
        elements: [
          {
            id: 'c1',
            type: 'character2d',
            asset: 'nikki',
            actions: [
              { name: 'idle', duration: 8 },
              { name: 'talk', duration: 6 },
            ],
            timeline: { start: 0, duration: 'until end' },
            placement: { slot: 'character-left' },
          },
        ],
      },
    ],
  })
}

async function frameAt(t: number): Promise<PNG> {
  const b64 = await session!.page.evaluate(async (time) => {
    await window.renderer.seek(time)
    return window.renderer.captureBase64()
  }, t)
  return PNG.sync.read(Buffer.from(b64, 'base64'))
}

/** Mean absolute RGB difference over the character's box, 0..255. */
function change(a: PNG, b: PNG): number {
  let sum = 0
  let n = 0
  const x0 = Math.max(0, Math.floor(el.box.x))
  const y0 = Math.max(0, Math.floor(el.box.y))
  const x1 = Math.min(a.width, Math.ceil(el.box.x + el.box.w))
  const y1 = Math.min(a.height, Math.ceil(el.box.y + el.box.h))
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * a.width + x) * 4
      sum +=
        Math.abs(a.data[i]! - b.data[i]!) +
        Math.abs(a.data[i + 1]! - b.data[i + 1]!) +
        Math.abs(a.data[i + 2]! - b.data[i + 2]!)
      n += 3
    }
  }
  return sum / n
}

/** The mid-frame time of frame index n (0-based from the scene start). */
const at = (n: number) => (n + 0.5) / FPS

async function changeAcross(n: number): Promise<number> {
  return change(await frameAt(at(n)), await frameAt(at(n + 1)))
}

async function usualChange(from: number, to: number): Promise<number> {
  const diffs: number[] = []
  let prev = await frameAt(at(from))
  for (let n = from + 1; n <= to; n++) {
    const next = await frameAt(at(n))
    diffs.push(change(prev, next))
    prev = next
  }
  diffs.sort((x, y) => x - y)
  return diffs[Math.floor(diffs.length / 2)]!
}

function px(png: PNG, sx: number, sy: number): number[] {
  const s = el.box.w / 2160
  const i = (Math.round(el.box.y + sy * s) * png.width + Math.round(el.box.x + sx * s)) * 4
  return [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!]
}

describe.skipIf(!packed)('Nikki idle then talk at 1080p (WP 2.8)', () => {
  beforeAll(async () => {
    mkdirSync(outDir, { recursive: true })
    scene = sceneJson()
    const resolved = resolveScene(scene)
    el = resolved.scenes[0]!.elements[0]!
    session = await openSession({ projectDir: charactersDir })
    await session.load(resolved)
    probe = await runProbe(session)
  }, 180_000)

  afterAll(async () => {
    await session?.close()
  })

  it('decodes the mid file for a 1080p frame and tints the jacket with the brand colour', async () => {
    expect(el.characterFile?.src).toBe('nikki/mid.webm')
    expect(el.tint).toBe('#1F6FEB')
    const png = await frameAt(at(30))
    writeFileSync(join(outDir, 'idle-1s.png'), PNG.sync.write(png))
    const jacket = px(png, 960, 900)
    expect(
      Math.abs(jacket[0]! - 0x1f) + Math.abs(jacket[1]! - 0x6f) + Math.abs(jacket[2]! - 0xeb),
    ).toBeLessThan(40)
    const chinos = px(png, 1150, 1400)
    expect(
      Math.abs(chinos[0]! - 0x8a) + Math.abs(chinos[1]! - 0x81) + Math.abs(chinos[2]! - 0x78),
    ).toBeLessThan(40)
  }, 60_000)

  it('shows no seam at the idle loop wrap, the idle to talk cut, or the talk loop wrap', async () => {
    // idle: source frames 1..120 at scene frames 0..119, again at 120..239; talk from 240:
    // intro 201..209 at 240..248, loop 210..299 at 249..338, again from 339.
    const idleUsual = await usualChange(60, 68)
    const idleWrap = await changeAcross(119)
    const cut = await changeAcross(239)
    const talkUsual = await usualChange(262, 270)
    const talkWrap = await changeAcross(338)
    record('changePerFrame', { idleUsual, idleWrap, cut, talkUsual, talkWrap })
    console.log(
      `change per frame (mean abs RGB over the box): idle usual ${idleUsual.toFixed(3)}, idle wrap ${idleWrap.toFixed(3)}, idle->talk cut ${cut.toFixed(3)}, talk usual ${talkUsual.toFixed(3)}, talk wrap ${talkWrap.toFixed(3)}`,
    )
    for (const [name, n] of [
      ['idle-wrap-before', 119],
      ['idle-wrap-after', 120],
      ['cut-before', 239],
      ['cut-after', 240],
      ['talk-wrap-before', 338],
      ['talk-wrap-after', 339],
    ] as const) {
      writeFileSync(join(outDir, `${name}.png`), PNG.sync.write(await frameAt(at(n))))
    }
    const allow = (usual: number) => Math.max(4 * usual, 0.75)
    expect(idleWrap, 'idle loop wrap').toBeLessThanOrEqual(allow(idleUsual))
    expect(cut, 'cut from idle to talk (both on the home pose)').toBeLessThanOrEqual(
      allow(idleUsual),
    )
    expect(talkWrap, 'talk loop wrap').toBeLessThanOrEqual(allow(talkUsual))
  }, 240_000)

  it('seeks 60 consecutive 1080p frames with the mask and prints the cost per frame', async () => {
    await frameAt(at(250))
    const t0 = performance.now()
    for (let n = 251; n <= 310; n++) await frameAt(at(n))
    const ms = (performance.now() - t0) / 60
    record('seekMsPerFrame1080pMidWithMask', Number(ms.toFixed(1)))
    console.log(`1080p seek cost with the mask, mid file: ${ms.toFixed(1)} ms per frame`)
    expect(ms).toBeLessThan(500)
  }, 120_000)

  it('renders the scene as a draft MP4', async () => {
    const out = join(outDir, 'nikki-idle-talk-draft.mp4')
    const r = await renderVideo(session!, {
      scene,
      out,
      quality: 'draft',
      probe,
      projectDir: charactersDir,
    })
    record('draft', {
      width: r.width,
      height: r.height,
      frames: r.frames,
      duration: r.duration,
      rung: r.outcome.rung,
    })
    console.log(
      `draft render: ${r.width}x${r.height}, ${r.frames} frames, ${r.duration} s, rung ${r.outcome.rung}`,
    )
    expect(existsSync(r.file)).toBe(true)
    expect(r.frames).toBe(14 * FPS)
  }, 600_000)
})
