// WP 2.4 proof, end to end: the synthetic character's PNG sequences, with a mask, are packed by
// scripts/pack-character.ts into the folder the renderer plays (info.json, high/mid/low VP9
// alpha WebMs and their masks, thumbnail, LICENSE, report); the files probe as VP9 with alpha
// at the three sizes and the full frame count; a source with a planted seam is refused with
// nothing encoded; and the packed character plays through the character2d element with the
// right action on screen and the jacket tinted through the packed mask. Needs ffmpeg and Chrome.
import { execSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findFfprobe, openSession, type RenderSession } from '@oratostudio/render-host'
import {
  parseCharacterInfo,
  resolveScene,
  validateScene,
  type ResolvedElement,
} from '@oratostudio/scene-schema'
import { CHARACTER, makeCharacterSource, SOURCE } from '../../scripts/fixture-character.mjs'
import { packCharacter, PackError, type PackReport } from '../../scripts/pack-character.ts'
import {
  catalogueAsset,
  readCharacterFolder,
  variantsFor,
} from '../../packages/mcp-server/src/index.js'

const repoRoot = join(import.meta.dirname, '..', '..')
let tmp: string
let out: string
let report: PackReport
let session: RenderSession | null = null

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'oratostudio-pack-e2e-'))
  const src = makeCharacterSource(join(tmp, 'src'))
  out = join(tmp, 'project', 'synth')
  report = packCharacter(src, { out })
}, 120_000)

afterAll(async () => {
  await session?.close()
  rmSync(tmp, { recursive: true, force: true })
})

function probe(file: string) {
  const r = spawnSync(
    findFfprobe().path,
    [
      '-v',
      'error',
      '-count_frames',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=codec_name,width,height,nb_read_frames,r_frame_rate:stream_tags=alpha_mode',
      '-of',
      'json',
      file,
    ],
    { encoding: 'utf8' },
  )
  expect(r.status, r.stderr).toBe(0)
  return (JSON.parse(r.stdout) as { streams: Record<string, unknown>[] }).streams[0]!
}

describe('pack-character on the synthetic character', () => {
  it('writes the character folder and a clean report with file sizes', () => {
    expect(readdirSync(out).sort()).toEqual([
      'LICENSE',
      'high.mask.webm',
      'high.webm',
      'info.json',
      'low.mask.webm',
      'low.webm',
      'mid.mask.webm',
      'mid.webm',
      'pack-report.json',
      'thumbnail.png',
    ])
    expect(report.errors).toEqual([])
    expect(report.warnings).toEqual([])
    expect(report.frames).toBe(108)
    expect(report.files.map((f) => f.file)).toEqual([
      'high.webm',
      'mid.webm',
      'low.webm',
      'high.mask.webm',
      'mid.mask.webm',
      'low.mask.webm',
    ])
    for (const f of report.files) expect(f.bytes).toBeGreaterThan(1000)
    expect(JSON.parse(readFileSync(join(out, 'pack-report.json'), 'utf8')).totalBytes).toBe(
      report.totalBytes,
    )
  })

  it('info.json loads through the WP 2.1 loader and carries the action map in seconds', () => {
    const r = parseCharacterInfo(JSON.parse(readFileSync(join(out, 'info.json'), 'utf8')))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.info).toMatchObject({
      name: 'synth',
      fps: 30,
      size: { width: 540, height: 540 },
      facing: 'right',
      groundY: 499,
      tint: { mask: 'mask', default: '#3B6EA8' },
      actions: {
        idle: { start: 0, end: 1, loop: { start: 0, end: 1 }, default: true },
        wave: { start: 1, end: 2.2, loop: { start: 1.2, end: 2 } },
        talk: { start: 2.2, end: 3.6, loop: { start: 2.5, end: 3.3 } },
      },
    })
  })

  it('every WebM is VP9 with alpha, at full, half and quarter size, with all 108 frames', () => {
    for (const [file, w] of [
      ['high.webm', 540],
      ['mid.webm', 270],
      ['low.webm', 136],
      ['high.mask.webm', 540],
      ['low.mask.webm', 136],
    ] as const) {
      const s = probe(join(out, file))
      expect(s, file).toMatchObject({
        codec_name: 'vp9',
        width: w,
        height: w,
        r_frame_rate: '30/1',
        nb_read_frames: '108',
        tags: { alpha_mode: '1' },
      })
    }
    const thumb = PNG.sync.read(readFileSync(join(out, 'thumbnail.png')))
    expect(thumb.width).toBe(512)
  })

  it('refuses a source with a planted seam and encodes nothing', () => {
    const src = makeCharacterSource(join(tmp, 'seam'), { plant: 'seam' })
    const seamOut = join(tmp, 'seam-out')
    let err: unknown
    try {
      packCharacter(src, { out: seamOut })
    } catch (e) {
      err = e
    }
    expect(err).toBeInstanceOf(PackError)
    expect((err as PackError).message).toMatch(/validation found 1 error\(s\); nothing was encoded/)
    expect((err as PackError).message).toMatch(/talk ends .* away from the home pose \(frame 242/)
    expect((err as PackError).report?.errors).toHaveLength(1)
    expect(existsSync(seamOut)).toBe(false)
  })
})

describe('the packed character plays through the character2d element', () => {
  let el: ResolvedElement
  const BRAND = [0x1f, 0x6f, 0xeb]

  async function frameAt(t: number): Promise<PNG> {
    const b64 = await session!.page.evaluate(async (time) => {
      await window.renderer.seek(time)
      return window.renderer.captureBase64()
    }, t)
    return PNG.sync.read(Buffer.from(b64, 'base64'))
  }

  function px(png: PNG, sx: number, sy: number): number[] {
    const s = el.box.w / CHARACTER.width
    const i = (Math.round(el.box.y + sy * s) * png.width + Math.round(el.box.x + sx * s)) * 4
    return [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!]
  }

  const near = (a: number[], b: readonly number[], tol = 24) =>
    a.every((v, i) => Math.abs(v - b[i]!) <= tol)

  beforeAll(async () => {
    execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
    const info = JSON.parse(readFileSync(join(out, 'info.json'), 'utf8'))
    const scene = resolveScene(
      validateScene({
        version: 1,
        settings: { aspect: '16:9', width: 960, height: 540, background: '#0B1021' },
        assets: [
          {
            id: 'synth',
            kind: 'character2d',
            src: `${basename(out)}/high.webm`,
            meta: {
              width: info.size.width,
              height: info.size.height,
              hasAlpha: true,
              fps: info.fps,
              facing: info.facing,
              groundY: info.groundY,
              tint: info.tint,
              actions: info.actions,
            },
          },
        ],
        scenes: [
          {
            id: 's1',
            duration: 4,
            elements: [
              {
                id: 'c1',
                type: 'character2d',
                asset: 'synth',
                actions: [{ name: 'idle' }, { name: 'wave' }, { name: 'talk' }],
                timeline: { start: 0, duration: 'until end' },
                placement: { slot: 'character-left' },
              },
            ],
          },
        ],
      }),
    )
    el = scene.scenes[0]!.elements[0]!
    session = await openSession({ projectDir: dirname(out) })
    await session.load(scene)
  }, 120_000)

  it('idle at the home pose, wave raises the red arm, talk shows the blue mouth', async () => {
    const arm = [SOURCE.arm.x + SOURCE.arm.w / 2, SOURCE.arm.y + SOURCE.arm.h / 2] as const
    const mouth = [
      SOURCE.mouth.x + SOURCE.mouth.w / 2,
      SOURCE.mouth.y + SOURCE.mouth.h / 2,
    ] as const
    const body = [CHARACTER.body.x + CHARACTER.body.w / 2, 420] as const
    const idle = await frameAt(0.5)
    expect(near(px(idle, ...body), CHARACTER.colors.idle)).toBe(true)
    expect(near(px(idle, ...arm), [0x0b, 0x10, 0x21])).toBe(true)
    // wave occupies element 1..2.2 s (one pass); its loop is 1.2..2.
    const wave = await frameAt(1.6)
    expect(near(px(wave, ...arm), SOURCE.colors.arm)).toBe(true)
    const talk = await frameAt(3)
    expect(near(px(talk, ...mouth), SOURCE.colors.mouth)).toBe(true)
    expect(near(px(talk, ...arm), [0x0b, 0x10, 0x21])).toBe(true)
  })

  it('the packed mask tints the jacket with the brand colour', async () => {
    const png = await frameAt(0.5)
    const j = [
      CHARACTER.jacket.x + CHARACTER.jacket.w / 2,
      CHARACTER.jacket.y + CHARACTER.jacket.h / 2,
    ] as const
    expect(el.tint).toBe('#1F6FEB')
    expect(near(px(png, ...j), BRAND)).toBe(true)
  })
})

describe('the renderer decodes the character file that fits (WP 2.5)', () => {
  // At 480x270 the character slot is about 168 px wide: the half-size file (270 px) is the
  // smallest at least that wide. wave gets a crop in info.json pixels that leaves out the arm,
  // so the arm only disappears if the crop is scaled to the smaller file.
  const BG = [0x0b, 0x10, 0x21]
  let el: ResolvedElement
  const requested: string[] = []

  async function frameAt(t: number): Promise<PNG> {
    const b64 = await session!.page.evaluate(async (time) => {
      await window.renderer.seek(time)
      return window.renderer.captureBase64()
    }, t)
    return PNG.sync.read(Buffer.from(b64, 'base64'))
  }
  function px(png: PNG, sx: number, sy: number): number[] {
    const s = el.box.w / CHARACTER.width
    const i = (Math.round(el.box.y + sy * s) * png.width + Math.round(el.box.x + sx * s)) * 4
    return [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!]
  }
  const near = (a: number[], b: readonly number[], tol = 30) =>
    a.every((v, i) => Math.abs(v - b[i]!) <= tol)

  beforeAll(async () => {
    const entry = readCharacterFolder(out, 'synth')
    if (!('info' in entry)) throw new Error(entry.errors.join())
    const info = entry.info
    const asset = catalogueAsset(entry)
    const scene = resolveScene(
      validateScene({
        version: 1,
        settings: { aspect: '16:9', width: 480, height: 270, background: '#0B1021' },
        assets: [
          {
            ...asset,
            src: `${basename(out)}/${entry.video}`,
            meta: {
              ...asset.meta,
              variants: variantsFor(entry, `${basename(out)}/`),
              actions: {
                ...info.actions,
                wave: { ...info.actions.wave!, crop: { x: 0, y: 0, width: 360, height: 540 } },
              },
            },
          },
        ],
        scenes: [
          {
            id: 's1',
            duration: 4,
            elements: [
              {
                id: 'c1',
                type: 'character2d',
                asset: 'synth',
                actions: [{ name: 'idle' }, { name: 'wave' }, { name: 'talk' }],
                timeline: { start: 0, duration: 'until end' },
                placement: { slot: 'character-left' },
              },
            ],
          },
        ],
      }),
    )
    el = scene.scenes[0]!.elements[0]!
    session!.page.on('request', (r) => requested.push(new URL(r.url()).pathname))
    await session!.load(scene)
  }, 120_000)

  it('the resolver picks mid for a 168 px character, and the page loads mid and its mask only', () => {
    expect(el.box.w).toBeLessThan(270)
    expect(el.characterFile).toEqual({ src: `${basename(out)}/mid.webm`, width: 270, height: 270 })
    const webms = [...new Set(requested.filter((p) => p.endsWith('.webm')).map((p) => basename(p)))]
    expect(webms.sort()).toEqual(['mid.mask.webm', 'mid.webm'])
  })

  it('the crop, given in info.json pixels, is scaled to the smaller file', async () => {
    const arm = [SOURCE.arm.x + SOURCE.arm.w / 2, SOURCE.arm.y + SOURCE.arm.h / 2] as const
    const body = [CHARACTER.body.x + CHARACTER.body.w / 2, 420] as const
    const wave = await frameAt(1.6)
    expect(near(px(wave, ...body), CHARACTER.colors.idle)).toBe(true)
    // The arm (x 370..410) lies outside the crop (x 0..360): background there, not red.
    expect(near(px(wave, ...arm), BG)).toBe(true)
    // talk has no crop: the mouth shows, so the right part of the frame is drawn again.
    const talk = await frameAt(3)
    const mouth = [
      SOURCE.mouth.x + SOURCE.mouth.w / 2,
      SOURCE.mouth.y + SOURCE.mouth.h / 2,
    ] as const
    expect(near(px(talk, ...mouth), SOURCE.colors.mouth)).toBe(true)
  })
})
