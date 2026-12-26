// WP 2.10 proof: every packed action of Nikki's other than idle plays in a short 1080p scene,
// idle for one loop (4 s) and then the action for two loops to the end. Through the
// character2d element: the action is visibly not idle (the frame in the middle of its first
// loop differs from an idle frame far more than consecutive idle frames do), and there is no
// seam at the cut from idle or at the action's loop wrap (the change across each stays within
// four times the usual change inside that loop, or an ordinary frame step). A still per action
// and the numbers go to fixtures/out/nikki-actions/ for docs/04, and the new actions chained
// render as one draft MP4 for the desk. Skips when Nikki is not packed. Needs Chrome and ffmpeg.
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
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
  characterMeta,
  readCharacterFolder,
  variantsFor,
} from '../../packages/mcp-server/src/index.js'

const repoRoot = join(import.meta.dirname, '..', '..')
const nikkiDir = join(repoRoot, 'packages', 'assets', 'characters', 'nikki')
const outDir = join(repoRoot, 'fixtures', 'out', 'nikki-actions')
const projectDir = join(outDir, 'project')
const packed = existsSync(join(nikkiDir, 'info.json'))
const FPS = 30
const IDLE_SECONDS = 4

/** The actions the gate (WP 2.9) already covers; the rest are WP 2.10's batches. */
const GATE_ACTIONS = new Set(['idle', 'talk', 'wave', 'point'])

const measured: Record<string, unknown> = {}
function record(key: string, value: unknown) {
  measured[key] = value
  writeFileSync(join(outDir, 'measure.json'), JSON.stringify(measured, null, 2) + '\n')
}

function entryOf() {
  const entry = readCharacterFolder(nikkiDir, 'nikki')
  if (!('info' in entry)) throw new Error(entry.errors.join('; '))
  return entry
}

/** Idle for one loop, then the named actions, the last to the end of the scene. */
function shortScene(actions: { name: string; duration?: number }[], duration: number): Scene {
  const entry = entryOf()
  const prefix = 'media/nikki/'
  return validateScene({
    version: 1,
    settings: { aspect: '16:9', width: 1920, height: 1080, background: '#0B1021' },
    assets: [
      {
        id: 'nikki',
        kind: 'character2d',
        src: `${prefix}${entry.video}`,
        meta: characterMeta(entry.info, {}, variantsFor(entry, prefix)),
      },
    ],
    scenes: [
      {
        id: 's1',
        duration,
        elements: [
          {
            id: 'c1',
            type: 'character2d',
            asset: 'nikki',
            actions: [{ name: 'idle', duration: IDLE_SECONDS }, ...actions],
            timeline: { start: 0, duration: 'until end' },
            placement: { slot: 'character-left' },
          },
        ],
      },
    ],
  })
}

let session: RenderSession | null = null
let probe: HostProbeResult
let el: ResolvedElement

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

/** The mid-frame time of scene frame n (0-based). */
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

const allow = (usual: number) => Math.max(4 * usual, 0.75)

describe.skipIf(!packed)('Nikki actions in short scenes (WP 2.10)', () => {
  const info = packed ? entryOf().info : null
  const actions = info ? Object.keys(info.actions).filter((a) => a !== 'idle') : []

  beforeAll(async () => {
    for (const sub of ['media/nikki', 'renders', 'history']) {
      mkdirSync(join(projectDir, sub), { recursive: true })
    }
    const entry = entryOf()
    for (const f of entry.files) {
      if (f.endsWith('.webm') || f === 'info.json') {
        copyFileSync(join(nikkiDir, f), join(projectDir, 'media', 'nikki', f))
      }
    }
    session = await openSession({ projectDir })
    probe = await runProbe(session)
  }, 180_000)

  afterAll(async () => {
    await session?.close()
  })

  it.each(actions)(
    '%s: visibly not idle, no seam at the cut in or at the loop wrap',
    async (name) => {
      const a = info!.actions[name]!
      const introFrames = Math.round((a.loop.start - a.start) * FPS)
      const loopFrames = Math.round((a.loop.end - a.loop.start) * FPS)
      const exitFrames = Math.round((a.end - a.loop.end) * FPS)
      const duration = IDLE_SECONDS + (introFrames + 2 * loopFrames + exitFrames) / FPS
      // An action that crosses the frame needs a side to leave by (WP 2.14).
      const walk = info!.actions[name]!.travel ? { to: 'right' } : {}
      const scene = shortScene([{ name, ...walk }], duration)
      const resolved = resolveScene(scene)
      el = resolved.scenes[0]!.elements.find((e) => e.id === 'c1')!
      await session!.load(resolved)
      const placed = el.sprite!.actions.map((x) => [x.name, x.from, x.to, x.loops])
      expect(placed[0]).toEqual(['idle', 0, IDLE_SECONDS, 1])
      expect(placed[1]![0]).toBe(name)
      expect(placed[1]![1]).toBe(IDLE_SECONDS)
      expect(placed[1]![3]).toBeGreaterThanOrEqual(2)

      // Scene frames: idle 0..119; the intro from 120; the first loop pass from 120 + intro,
      // wrapping after loopFrames frames.
      const cut = IDLE_SECONDS * FPS - 1
      const loopStart = IDLE_SECONDS * FPS + introFrames
      const wrap = loopStart + loopFrames - 1
      const mid = loopStart + Math.floor(loopFrames / 2)
      const idleUsual = await usualChange(60, 68)
      const inner = Math.min(10, loopFrames - 4)
      const loopUsual = await usualChange(loopStart + 2, loopStart + 2 + inner)
      const idleFrame = await frameAt(at(60))
      const actionFrame = await frameAt(at(mid))
      const vsIdle = change(idleFrame, actionFrame)
      const cutIn = await changeAcross(cut)
      const loopWrap = await changeAcross(wrap)
      writeFileSync(join(outDir, `${name}.png`), PNG.sync.write(actionFrame))
      record(name, {
        frames: { intro: introFrames, loop: loopFrames, exit: exitFrames },
        changePerFrame: { idleUsual, loopUsual, cutIn, loopWrap },
        vsIdle,
      })
      console.log(
        `${name}: usual idle ${idleUsual.toFixed(3)} loop ${loopUsual.toFixed(3)}; cut in ${cutIn.toFixed(3)}, loop wrap ${loopWrap.toFixed(3)}; against idle ${vsIdle.toFixed(2)}`,
      )
      expect(vsIdle, `${name} against idle`).toBeGreaterThan(Math.max(1, 8 * idleUsual))
      expect(cutIn, `${name}: idle to ${name}`).toBeLessThanOrEqual(allow(idleUsual))
      expect(loopWrap, `${name}: loop wrap`).toBeLessThanOrEqual(allow(loopUsual))
    },
    300_000,
  )

  it('renders the new actions chained as a draft MP4', async () => {
    // An action that crosses the frame walks out, so it comes last (WP 2.14); the others keep their order.
    const crosses = (a: string) => (info!.actions[a]!.travel ? 1 : 0)
    const fresh = actions
      .filter((a) => !GATE_ACTIONS.has(a))
      .sort((a, b) => crosses(a) - crosses(b))
    if (fresh.length === 0) return
    let duration = IDLE_SECONDS
    const list = fresh.map((name) => {
      const a = info!.actions[name]!
      const d = a.end - a.start + (a.loop.end - a.loop.start)
      duration += d
      return { name, duration: d }
    })
    const last = list[list.length - 1]!
    const scene = shortScene(
      [
        ...list.slice(0, -1),
        { name: last.name, ...(info!.actions[last.name]!.travel ? { to: 'right' } : {}) },
      ],
      Math.round(duration * FPS) / FPS,
    )
    const out = join(outDir, 'nikki-actions-draft.mp4')
    const r = await renderVideo(session!, { scene, out, quality: 'draft', probe, projectDir })
    record('draft', { actions: fresh, width: r.width, height: r.height, frames: r.frames })
    console.log(`draft of ${fresh.join(', ')}: ${r.width}x${r.height}, ${r.frames} frames`)
    expect(existsSync(r.file)).toBe(true)
    expect(r.frames).toBe(Math.round(duration * FPS))
  }, 600_000)
})
