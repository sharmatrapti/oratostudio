#!/usr/bin/env node
// WP 2.4 measurement (recorded in docs/04): VP9 CRF and keyframe interval for a 2160 px
// character, and the cost of the separate tint mask at render time. Uses the synthetic
// character with soft gradient shading (scripts/fixture-character.mjs, soft: true), packed by
// scripts/pack-character.ts, and the render page through render-host.
//
//   node scripts/measure-character.ts [--size 2160] [--out fixtures/out/measure-character]
//
// For each CRF: high.webm size, MB per minute, encode time, and SSIM / PSNR of the decoded
// video against the source PNGs. For the render: ms per frame for 60 consecutive frames at
// 1920x1080 with the mask, without it, and with a 5 s keyframe interval.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, linkSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { findFfmpeg, openSession, resolveAtSize } from '@oratostudio/render-host'
import { validateScene } from '@oratostudio/scene-schema'
import { makeCharacterSource } from './fixture-character.mjs'
import {
  listFrames,
  packCharacter,
  planPack,
  readActionsFile,
  type PackReport,
} from './pack-character.ts'

const args = process.argv.slice(2)
const arg = (name: string, d: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1]! : d
}
const size = Number(arg('--size', '2160'))
const root = resolve(arg('--out', 'fixtures/out/measure-character'))
const ffmpeg = findFfmpeg().path
mkdirSync(root, { recursive: true })

const log = (s: string) => process.stdout.write(s + '\n')

// ---- source
const src = join(root, `src-${size}`)
if (!existsSync(join(src, 'actions.yaml'))) {
  const t0 = performance.now()
  makeCharacterSource(src, { size, soft: true })
  log(`source: ${size} px soft-shaded, ${((performance.now() - t0) / 1000).toFixed(1)} s`)
}
const plan = planPack(readActionsFile(join(src, 'actions.yaml')))
const seq = join(root, 'seq')
rmSync(seq, { recursive: true, force: true })
mkdirSync(seq, { recursive: true })
plan.actions
  .flatMap((a) => listFrames(join(src, 'render'), 'beauty', a))
  .forEach((f, i) => {
    const to = join(seq, `${String(i).padStart(6, '0')}.png`)
    try {
      linkSync(f, to)
    } catch {
      copyFileSync(f, to)
    }
  })

function quality(webm: string): { ssim: number; psnr: number } {
  const r = spawnSync(
    ffmpeg,
    [
      '-hide_banner',
      '-i',
      webm,
      '-framerate',
      '30',
      '-i',
      join(seq, '%06d.png'),
      '-lavfi',
      '[0:v]format=yuv420p,split[a1][a2];[1:v]format=yuv420p,split[b1][b2];[a1][b1]ssim;[a2][b2]psnr',
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8', maxBuffer: 1 << 26 },
  )
  const ssim = /SSIM .*All:([\d.]+)/.exec(r.stderr)
  const psnr = /PSNR .*average:([\d.inf]+)/.exec(r.stderr)
  return { ssim: ssim ? Number(ssim[1]) : NaN, psnr: psnr ? Number(psnr[1]) : NaN }
}

// ---- CRF sweep (high only)
const results: Record<string, unknown> = { size, frames: plan.totalFrames }
const crfs: Record<string, unknown>[] = []
// --render-only reuses the packed folders of an earlier run and times the render alone.
const renderOnly = args.includes('--render-only')
for (const crf of renderOnly ? [] : [16, 20, 24, 28, 32]) {
  const out = join(root, `crf${crf}`)
  const r: PackReport = packCharacter(src, {
    out,
    crf,
    keyframes: 30,
    sizes: ['high'],
    force: true,
  })
  const high = r.files.find((f) => f.file === 'high.webm')!
  const mask = r.files.find((f) => f.file === 'high.mask.webm')!
  const q = quality(join(out, 'high.webm'))
  const row = {
    crf,
    bytes: high.bytes,
    mbPerMinute: high.mbPerMinute,
    maskMbPerMinute: mask.mbPerMinute,
    encodeSeconds: high.encodeSeconds,
    ...q,
  }
  crfs.push(row)
  log(`crf ${crf}: ${JSON.stringify(row)}`)
}
results.crf = crfs

if (!renderOnly || !existsSync(join(root, 'crf24-g150', 'high.webm'))) {
  const g150 = packCharacter(src, {
    out: join(root, 'crf24-g150'),
    crf: 24,
    keyframes: 150,
    sizes: ['high'],
    force: true,
  })
  results.keyframes150 = g150.files.find((f) => f.file === 'high.webm')
  log(`crf 24, keyframes 150: ${JSON.stringify(results.keyframes150)}`)
}

// The half-size file, what a 1080p render needs (the character slot is about 700 px tall).
if (!existsSync(join(root, 'crf24-mid', 'mid.mask.webm'))) {
  packCharacter(src, {
    out: join(root, 'crf24-mid'),
    crf: 24,
    keyframes: 30,
    sizes: ['mid'],
    force: true,
  })
}

// ---- render cost: mask or not, keyframe interval, full or half size
const session = await openSession({ projectDir: root })
async function msPerFrame(
  folder: string,
  withMask: boolean,
  file: 'high' | 'mid' | 'auto' = 'high',
): Promise<number> {
  // 'auto': the asset lists both sizes as variants and the resolver picks (WP 2.5).
  const k = file === 'mid' ? 2 : 1
  const variants =
    file === 'auto'
      ? {
          variants: [
            { src: 'crf24/high.webm', width: size, height: size },
            { src: 'crf24-mid/mid.webm', width: size / 2, height: size / 2 },
          ],
        }
      : {}
  const info = plan.info
  const scene = validateScene({
    version: 1,
    settings: { aspect: '16:9', background: '#0B1021' },
    assets: [
      {
        id: 'c',
        kind: 'character2d',
        src: file === 'auto' ? 'crf24/high.webm' : `${folder}/${file}.webm`,
        meta: {
          width: size / k,
          height: size / k,
          hasAlpha: true,
          fps: info.fps,
          facing: 'right',
          ...(info.groundY !== undefined ? { groundY: info.groundY / k } : {}),
          ...(withMask ? { tint: info.tint } : {}),
          actions: info.actions,
          ...variants,
        },
      },
    ],
    scenes: [
      {
        id: 's1',
        duration: 3.5,
        elements: [
          {
            id: 'c1',
            type: 'character2d',
            asset: 'c',
            actions: [{ name: 'idle' }, { name: 'wave' }, { name: 'talk' }],
            timeline: { start: 0, duration: 'until end' },
            placement: { slot: 'character-left' },
          },
        ],
      },
    ],
  })
  await session.load(resolveAtSize(scene, 1920, 1080))
  await session.page.evaluate((t) => window.renderer.seek(t), 0)
  const frames = 60
  const t0 = performance.now()
  for (let i = 1; i <= frames; i++) {
    await session.page.evaluate((t) => window.renderer.seek(t), i / 30)
  }
  return Math.round(((performance.now() - t0) / frames) * 10) / 10
}
try {
  results.render = {
    withMask: await msPerFrame('crf24', true),
    noMask: await msPerFrame('crf24', false),
    keyframes150WithMask: await msPerFrame('crf24-g150', true),
    midWithMask: await msPerFrame('crf24-mid', true, 'mid'),
    midNoMask: await msPerFrame('crf24-mid', false, 'mid'),
    autoWithMask: await msPerFrame('', true, 'auto'),
  }
  log(`render ms/frame at 1920x1080: ${JSON.stringify(results.render)}`)
} finally {
  await session.close()
}
rmSync(seq, { recursive: true, force: true })
writeFileSync(join(root, 'measure.json'), JSON.stringify(results, null, 2) + '\n')
log(`-> ${join(root, 'measure.json')}`)
