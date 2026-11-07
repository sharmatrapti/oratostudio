// WP 2.9, the Stage 2 gate (docs/05): with Nikki packed into packages/assets/characters/nikki,
// (1) a 15 s 1080p video of her idle, waving, talking and pointing under a title renders with
// no seam at any cut or loop wrap (the change across each boundary stays within four times the
// usual change inside the loop); (2) "put her on the right and make her point at the title" is
// one element_edit call through the MCP server, after one character_add from the catalogue,
// and she comes out mirrored in the right slot; (3) the same scene renders from the
// CreateStudio alpha export (Jack, art/createstudio/jack, never shipped, D8) dropped into
// media/, his version 19 s because his talk is 8 s; (4) the 1080p seek cost with the mask on
// the mid file is recorded for docs/04. Skips when Nikki is not packed; (3) skips when the
// export is not on this machine. Needs Chrome and ffmpeg.
import { execSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
  RenderHost,
  variantsFor,
} from '../../packages/mcp-server/src/index.js'
import { connect, type Harness } from '../../packages/mcp-server/test/harness.js'

const repoRoot = join(import.meta.dirname, '..', '..')
const charactersDir = join(repoRoot, 'packages', 'assets', 'characters')
const nikkiDir = join(charactersDir, 'nikki')
const jackDir = join(repoRoot, 'art', 'createstudio', 'jack')
const outDir = join(repoRoot, 'fixtures', 'out', 'nikki-gate')
const projectDir = join(outDir, 'project')
const packed = existsSync(join(nikkiDir, 'info.json'))
const jackHere = existsSync(join(jackDir, 'info.json'))
const FPS = 30
const measured: Record<string, unknown> = {}
function record(key: string, value: unknown) {
  measured[key] = value
  writeFileSync(join(outDir, 'measure.json'), JSON.stringify(measured, null, 2) + '\n')
}

/** The gate's action list: idle, a wave, talk, then point to the end. */
const ACTIONS = [
  { name: 'idle', duration: 4 },
  { name: 'wave', duration: 3.2 },
  { name: 'talk', duration: 3.6 },
  { name: 'point' },
]

/** The gate scene: a title in the top slot and a character in the left slot. */
function gateScene(name: string, folder: string, duration: number): Scene {
  const entry = readCharacterFolder(folder, name)
  if (!('info' in entry)) throw new Error(entry.errors.join('; '))
  const prefix = `media/${name}/`
  return validateScene({
    version: 1,
    settings: { aspect: '16:9', width: 1920, height: 1080, background: '#0B1021' },
    assets: [
      {
        id: name,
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
            id: 'title',
            type: 'text',
            text: 'Oratostudio',
            role: 'title',
            size: 'm',
            timeline: { start: 0, duration: 'until end' },
            placement: { slot: 'title-top' },
          },
          {
            id: 'c1',
            type: 'character2d',
            asset: name,
            actions: ACTIONS,
            timeline: { start: 0, duration: 'until end' },
            placement: { slot: 'character-left' },
          },
        ],
      },
    ],
  })
}

/** Copy a character folder into the project's media/, as a user would drop it in. */
function dropIn(from: string, name: string) {
  const dest = join(projectDir, 'media', name)
  mkdirSync(dest, { recursive: true })
  const entry = readCharacterFolder(from, name)
  if (!('info' in entry)) throw new Error(entry.errors.join('; '))
  for (const f of entry.files) {
    if (f.endsWith('.webm') || f === 'info.json') copyFileSync(join(from, f), join(dest, f))
  }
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

/** Share of the character's box that is not the background colour. */
function coverage(png: PNG): number {
  let on = 0
  let n = 0
  for (let y = Math.floor(el.box.y); y < Math.ceil(el.box.y + el.box.h); y++) {
    for (let x = Math.floor(el.box.x); x < Math.ceil(el.box.x + el.box.w); x++) {
      const i = (y * png.width + x) * 4
      if (
        Math.abs(png.data[i]! - 0x0b) + Math.abs(png.data[i + 1]! - 0x10) + Math.abs(png.data[i + 2]! - 0x21) >
        24
      )
        on++
      n++
    }
  }
  return on / n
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

async function still(name: string, n: number) {
  writeFileSync(join(outDir, `${name}.png`), PNG.sync.write(await frameAt(at(n))))
}

describe.skipIf(!packed)('Stage 2 gate (WP 2.9)', () => {
  beforeAll(async () => {
    for (const sub of ['media', 'renders', 'history']) {
      mkdirSync(join(projectDir, sub), { recursive: true })
    }
    dropIn(nikkiDir, 'nikki')
    if (jackHere) dropIn(jackDir, 'jack')
    session = await openSession({ projectDir })
    probe = await runProbe(session)
  }, 180_000)

  afterAll(async () => {
    await session?.close()
  })

  describe('the 15 s video: idle, wave, talk, point', () => {
    let scene: Scene
    beforeAll(async () => {
      scene = gateScene('nikki', nikkiDir, 15)
      const resolved = resolveScene(scene)
      el = resolved.scenes[0]!.elements.find((e) => e.id === 'c1')!
      await session!.load(resolved)
    }, 60_000)

    it('lands each action on a loop boundary and picks the mid file at 1080p', () => {
      expect(el.characterFile?.src).toBe('media/nikki/mid.webm')
      expect(el.mirror).toBe(false)
      expect(el.sprite?.actions.map((a) => [a.name, a.from, a.to, a.loops])).toEqual([
        ['idle', 0, 4, 1],
        ['wave', 4, 7.2, 2],
        ['talk', 7.2, 10.8, 1],
        ['point', 10.8, 15, 3],
      ])
    })

    it('shows no seam at the three cuts or at the wave and point loop wraps', async () => {
      // Scene frames: idle 0..119; wave intro 120..131, loop 132..167 and 168..203, exit
      // 204..215; talk intro 216..224, loop 225..314, exit 315..323; point intro 324..338, loop
      // 339..383, 384..428, then 429.. to the end.
      const idleUsual = await usualChange(60, 68)
      const waveUsual = await usualChange(140, 150)
      const talkUsual = await usualChange(260, 268)
      const pointUsual = await usualChange(350, 360)
      const cuts = {
        idleToWave: await changeAcross(119),
        waveWrap: await changeAcross(167),
        waveToTalk: await changeAcross(215),
        talkToPoint: await changeAcross(323),
        pointWrap: await changeAcross(383),
        pointWrap2: await changeAcross(428),
      }
      record('changePerFrame', { idleUsual, waveUsual, talkUsual, pointUsual, ...cuts })
      console.log(
        `change per frame: usual idle ${idleUsual.toFixed(3)} wave ${waveUsual.toFixed(3)} talk ${talkUsual.toFixed(3)} point ${pointUsual.toFixed(3)}; ` +
          Object.entries(cuts)
            .map(([k, v]) => `${k} ${v.toFixed(3)}`)
            .join(', '),
      )
      for (const [name, n] of [
        ['idle-2s', 60],
        ['wave-5s', 150],
        ['talk-9s', 270],
        ['point-12s', 360],
      ] as const) {
        await still(name, n)
      }
      const allow = (usual: number) => Math.max(4 * usual, 0.75)
      expect(cuts.idleToWave, 'idle to wave').toBeLessThanOrEqual(allow(idleUsual))
      expect(cuts.waveWrap, 'wave loop wrap').toBeLessThanOrEqual(allow(waveUsual))
      expect(cuts.waveToTalk, 'wave to talk').toBeLessThanOrEqual(allow(idleUsual))
      expect(cuts.talkToPoint, 'talk to point').toBeLessThanOrEqual(allow(idleUsual))
      expect(cuts.pointWrap, 'point loop wrap').toBeLessThanOrEqual(allow(pointUsual))
      expect(cuts.pointWrap2, 'point loop wrap, second').toBeLessThanOrEqual(allow(pointUsual))
    }, 300_000)

    it('seeks 60 consecutive 1080p frames with the mask and prints the cost per frame', async () => {
      await frameAt(at(250))
      const t0 = performance.now()
      for (let n = 251; n <= 310; n++) await frameAt(at(n))
      const ms = (performance.now() - t0) / 60
      record('seekMsPerFrame1080pMidWithMask', Number(ms.toFixed(1)))
      console.log(`1080p seek cost with the mask, mid file: ${ms.toFixed(1)} ms per frame`)
      expect(ms).toBeLessThan(500)
    }, 120_000)

    it('renders the 15 s video as a draft MP4', async () => {
      const out = join(outDir, 'nikki-gate-draft.mp4')
      const r = await renderVideo(session!, { scene, out, quality: 'draft', probe, projectDir })
      record('nikkiDraft', { width: r.width, height: r.height, frames: r.frames, rung: r.outcome.rung })
      console.log(`Nikki draft: ${r.width}x${r.height}, ${r.frames} frames, rung ${r.outcome.rung}`)
      expect(existsSync(r.file)).toBe(true)
      expect(r.frames).toBe(15 * FPS)
    }, 600_000)
  })

  describe('"put her on the right and make her point at the title"', () => {
    const mcpDir = join(outDir, 'mcp-project')
    let h: Harness
    beforeAll(async () => {
      execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
      for (const sub of ['media', 'renders', 'history']) mkdirSync(join(mcpDir, sub), { recursive: true })
      const start = gateScene('nikki', nikkiDir, 15)
      start.assets = []
      start.scenes[0]!.elements = start.scenes[0]!.elements.filter((e) => e.id === 'title')
      writeFileSync(join(mcpDir, 'scene.json'), JSON.stringify(start, null, 2) + '\n')
      h = await connect(new RenderHost(), { charactersDir })
      const r = await h.call('project_open', { path: mcpDir })
      expect(r.ok, r.text).toBe(true)
    }, 180_000)

    afterAll(async () => {
      await h?.close()
    })

    it('is one character_add from the catalogue and one element_edit', async () => {
      const add = await h.call('character_add', {
        asset: 'nikki',
        slot: 'character-left',
        actions: ACTIONS,
      })
      expect(add.ok, add.text).toBe(true)
      const id = add.json!.id as string
      expect(add.json!.slot).toBe('character-left')
      const t0 = performance.now()
      const edit = await h.call('element_edit', {
        id,
        moveTo: 'character-right',
        patch: { actions: [{ name: 'point' }] },
      })
      const editMs = Math.round(performance.now() - t0)
      expect(edit.ok, edit.text).toBe(true)
      expect(edit.json!.slot).toBe('character-right')
      const saved = JSON.parse(readFileSync(join(mcpDir, 'scene.json'), 'utf8')) as Scene
      const c = saved.scenes[0]!.elements.find((e) => e.id === id)!
      if (c.type !== 'character2d') throw new Error(`${id} is a ${c.type}`)
      expect(c.placement).toEqual({ slot: 'character-right' })
      expect(c.actions).toEqual([{ name: 'point' }])
      const resolved = resolveScene(validateScene(saved)).scenes[0]!.elements.find((e) => e.id === id)!
      expect(resolved.mirror, 'she faces right, so the right slot mirrors her').toBe(true)
      const report = await h.call('layout_report', {})
      expect(report.ok, report.text).toBe(true)
      expect((report.json as { issues: unknown[] }).issues).toEqual([])
      const frame = await h.call('render_frame', { t: 1.2, width: 1280 })
      expect(frame.ok, frame.text).toBe(true)
      writeFileSync(join(outDir, 'right-point.png'), Buffer.from(frame.images[0]!.data, 'base64'))
      record('rightSlotEdit', { calls: 2, editMs })
      console.log(`right-slot edit: character_add + element_edit, the edit in ${editMs} ms`)
    }, 180_000)
  })

  describe.skipIf(!jackHere)('the same scene from the CreateStudio export', () => {
    let scene: Scene
    beforeAll(async () => {
      // Jack's talk is 8 s (CreateStudio exports it no shorter), so one pass of the same four
      // actions needs 19 s: 4 + 3 + 8 + 4.
      scene = gateScene('jack', jackDir, 19)
      const resolved = resolveScene(scene)
      el = resolved.scenes[0]!.elements.find((e) => e.id === 'c1')!
      await session!.load(resolved)
    }, 60_000)

    it('plays the same action list through the same element', async () => {
      expect(el.characterFile?.src).toBe('media/jack/jack-gate.webm')
      expect(el.sprite?.actions.map((a) => [a.name, a.from, a.to])).toEqual([
        ['idle', 0, 4],
        ['wave', 4, 7],
        ['talk', 7, 15],
        ['point', 15, 19],
      ])
      for (const [name, n] of [
        ['jack-idle-2s', 60],
        ['jack-wave-5.5s', 165],
        ['jack-talk-11s', 330],
        ['jack-point-17s', 510],
      ] as const) {
        const png = await frameAt(at(n))
        writeFileSync(join(outDir, `${name}.png`), PNG.sync.write(png))
        expect(coverage(png), name).toBeGreaterThan(0.05)
      }
    }, 120_000)

    it('renders as a draft MP4', async () => {
      const out = join(outDir, 'jack-gate-draft.mp4')
      const r = await renderVideo(session!, { scene, out, quality: 'draft', probe, projectDir })
      record('jackDraft', { frames: r.frames, rung: r.outcome.rung })
      expect(existsSync(r.file)).toBe(true)
      expect(r.frames).toBe(19 * FPS)
    }, 600_000)
  })
})
