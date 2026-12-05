#!/usr/bin/env node
// motion (WP 2.10): a quick look at a puppet's actions in motion, straight from the source
// (puppet.svg and actions.puppet.yaml), with no pack and no Chrome, so a change to the drawing
// or the keys can be checked in seconds. For each action it writes
//
//   <out>/<action>.strip.png   frames across the intro, the loop and the exit, each stamped
//                              with its frame number, the loop frames on a blue band
//   <out>/<action>.mp4         the intro, the loop twice and the exit at the puppet's fps,
//                              so the cut in, the wrap and the exit are seen as they play
//   <out>/all.mp4              the chosen actions one after another
//   <out>/motion.md            the report: the numbers per action, every strip and clip
//
// and prints, per action, the usual change between consecutive loop frames, the change across
// the loop wrap (a seam when it is over four times the usual step) and the largest change
// from the first frame (how much the action moves at all). The frames are the tinted beauty
// pass on a plain background, as the renderer would show them with the default tint.
//
//   node scripts/puppet/motion.ts <src> [--out <src>/preview] [--only a,b] [--size 480]
//                                 [--tint #rrggbb|none] [--strip 12] [--cols 6] [--mirror]
//                                 [--crop x;y;w;h] [--no-video]
//
// --size is the frame width in px (even, for the encode). --crop windows the strip's cells on
// a part of the drawing, in its own pixels (a hand, the face); the clips stay whole.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PNG } from 'pngjs'
import { findFfmpeg } from '@oratostudio/render-host'
import { nearest } from '@oratostudio/scene-schema'
import { issuesForAction, posesForAction, type ActionRange } from './keys.ts'
import { poseSvg, PuppetError } from './puppet-svg.ts'
import { loadPuppet, rasterise } from './render-puppet.ts'
import { tintFrame } from './review.ts'

export interface MotionOptions {
  /** Folder to write into; default <src>/preview. */
  out?: string
  /** Only these actions. */
  only?: string[]
  /** Frame width in px; default 480. */
  size?: number
  /** Colour multiplied into the tint zone; default the file's; 'none' for the bare drawing. */
  tint?: string
  /** Frames on the strip; default 12. */
  strip?: number
  /** Strip columns; default 6. */
  cols?: number
  /** Flip as the right slot would. */
  mirror?: boolean
  /** Window the strip's cells on a part of the drawing, in its own pixels. */
  crop?: { x: number; y: number; width: number; height: number }
  /** Skip the clips (no ffmpeg needed). */
  video?: boolean
  /** Background behind the frames. */
  background?: string
}

export interface ActionMotion {
  name: string
  frames: [number, number]
  loop: [number, number]
  /** Median change between consecutive loop frames, mean absolute RGB over the frame. */
  usual: number
  /** Change from the loop's last frame to its first. */
  wrap: number
  /** True when the wrap changes more than four times the usual step. */
  seam: boolean
  /** The largest change from the first frame: how far the action moves at all. */
  motion: number
  /** Motion rules the action breaks (spec 9.1): a foot out of reach, a held part that slides. */
  issues: string[]
  /** Frame numbers on the strip. */
  stripFrames: number[]
  strip: string
  clip?: string
  seconds: number
}

export interface MotionReport {
  src: string
  out: string
  width: number
  height: number
  fps: number
  tint?: string
  actions: ActionMotion[]
  all?: string
  report: string
  seconds: number
}

const BACKGROUND = '#e9e4dc'
const BAND = 36
const GAP = 16

function hex(c: string): [number, number, number] {
  const m = c.trim().match(/^#?([0-9a-f]{6})$/i)
  if (!m) throw new PuppetError(`colour "${c}" is not #rrggbb`)
  const v = parseInt(m[1]!, 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

/** The frame flattened onto an opaque background. */
export function flatten(png: PNG, rgb: [number, number, number]): PNG {
  const out = new PNG({ width: png.width, height: png.height })
  for (let i = 0; i < out.data.length; i += 4) {
    const a = png.data[i + 3]! / 255
    for (let k = 0; k < 3; k++) {
      out.data[i + k] = Math.round(png.data[i + k]! * a + rgb[k]! * (1 - a))
    }
    out.data[i + 3] = 255
  }
  return out
}

/** Mean absolute RGB difference over two frames of one size, 0..255. */
export function change(a: PNG, b: PNG): number {
  let sum = 0
  for (let i = 0; i < a.data.length; i += 4) {
    sum +=
      Math.abs(a.data[i]! - b.data[i]!) +
      Math.abs(a.data[i + 1]! - b.data[i + 1]!) +
      Math.abs(a.data[i + 2]! - b.data[i + 2]!)
  }
  return sum / ((a.data.length / 4) * 3)
}

function fill(
  png: PNG,
  x0: number,
  y0: number,
  w: number,
  h: number,
  rgb: [number, number, number],
): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const d = (y * png.width + x) * 4
      png.data[d] = rgb[0]
      png.data[d + 1] = rgb[1]
      png.data[d + 2] = rgb[2]
      png.data[d + 3] = 255
    }
  }
}

function blit(sheet: PNG, src: PNG, x0: number, y0: number): void {
  PNG.bitblt(src, sheet, 0, 0, src.width, src.height, x0, y0)
}

// A 3x5 digit font, enough to stamp a frame number on a band without a font file.
const DIGITS: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '001', '001', '001'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
}

function stamp(png: PNG, text: string, x0: number, y0: number, scale: number): void {
  let x = x0
  for (const ch of text) {
    const glyph = DIGITS[ch]
    if (glyph) {
      glyph.forEach((row, gy) => {
        for (let gx = 0; gx < 3; gx++) {
          if (row[gx] === '1')
            fill(png, x + gx * scale, y0 + gy * scale, scale, scale, [255, 255, 255])
        }
      })
    }
    x += 4 * scale
  }
}

/** Evenly spaced frames over the action with its ends and the loop's ends always in. */
export function stripFrames(frames: [number, number], loop: [number, number], n: number): number[] {
  const [a, b] = frames
  const must = [...new Set([a, loop[0], loop[1], b])]
  const count = Math.min(Math.max(n, must.length), b - a + 1)
  const picked: number[] = []
  for (let i = 0; i < count; i++) picked.push(Math.round(a + ((b - a) * i) / (count - 1)))
  // Each required frame takes the place of the nearest picked frame that is not itself required.
  for (const f of must) {
    if (picked.includes(f)) continue
    let best = -1
    for (let i = 0; i < picked.length; i++) {
      if (must.includes(picked[i]!)) continue
      if (best < 0 || Math.abs(picked[i]! - f) < Math.abs(picked[best]! - f)) best = i
    }
    picked[best] = f
  }
  return [...new Set(picked)].sort((x, y) => x - y)
}

function pickActions(all: ActionRange[], only?: string[]): ActionRange[] {
  if (!only) return all
  return only.map((name) => {
    const a = all.find((x) => x.name === name)
    if (!a) {
      const near = nearest(
        name,
        all.map((x) => x.name),
        {},
      )?.value
      throw new PuppetError(`--only ${name}: no such action${near ? `; nearest is "${near}"` : ''}`)
    }
    return a
  })
}

function encode(ffmpeg: string, frames: Buffer[], fps: number, out: string): void {
  const r = spawnSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-framerate',
      String(fps),
      '-i',
      '-',
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      out,
    ],
    { input: Buffer.concat(frames), windowsHide: true, maxBuffer: 1 << 30 },
  )
  if (r.status !== 0) {
    throw new PuppetError(`ffmpeg failed on ${out}: ${r.stderr?.toString() ?? r.error?.message}`)
  }
}

/** Render the check for a source folder. Returns what was written and measured. */
export function motionCheck(src: string, opts: MotionOptions = {}): MotionReport {
  const t0 = performance.now()
  src = resolve(src)
  const out = resolve(opts.out ?? join(src, 'preview'))
  const { file, doc, keys, actions } = loadPuppet(src)
  const size = opts.size ?? 480
  if (size % 2 !== 0 || size < 16) {
    throw new PuppetError(`--size ${size}: give an even number of pixels, for the encode`)
  }
  const height = Math.round((doc.height * size) / doc.width)
  const tint = opts.tint === 'none' ? undefined : (opts.tint ?? file.tint?.default)
  if (tint && !file.tint) throw new PuppetError('a tint needs a tint in actions.yaml')
  const bg = hex(opts.background ?? BACKGROUND)
  const video = opts.video ?? true
  const ffmpeg = video ? findFfmpeg().path : ''
  const chosen = pickActions(actions, opts.only)
  const mirror = opts.mirror ?? false
  const crop = opts.crop
  if (crop) {
    const inside =
      crop.x >= 0 &&
      crop.y >= 0 &&
      crop.width > 0 &&
      crop.height > 0 &&
      crop.x + crop.width <= doc.width &&
      crop.y + crop.height <= doc.height
    if (!inside) {
      throw new PuppetError(
        `--crop: the window must lie inside the ${doc.width}x${doc.height} drawing`,
      )
    }
  }
  mkdirSync(out, { recursive: true })
  const report: MotionReport = {
    src,
    out,
    width: size,
    height,
    fps: file.fps,
    actions: [],
    report: join(out, 'motion.md'),
    seconds: 0,
  }
  if (tint) report.tint = tint
  const everything: Buffer[] = []

  for (const a of chosen) {
    const ta = performance.now()
    const def = file.actions[a.name]!
    const loop: [number, number] = def.loop ?? a.frames
    const poses = posesForAction(doc, keys, a)
    const flat = new Map<number, PNG>()
    const bytes = new Map<number, Buffer>()
    for (let f = a.frames[0]; f <= a.frames[1]; f++) {
      const pose = poses.get(f)!
      let png: PNG = PNG.sync.read(rasterise(poseSvg(doc, pose, { layer: 'beauty', mirror }), size))
      if (tint) {
        const mask = PNG.sync.read(rasterise(poseSvg(doc, pose, { layer: 'mask', mirror }), size))
        png = tintFrame(png, mask, tint)
      }
      const opaque = flatten(png, bg)
      flat.set(f, opaque)
      bytes.set(f, PNG.sync.write(opaque))
    }

    // The numbers: the usual step inside the loop, the wrap, and how far the action goes.
    const steps: number[] = []
    for (let f = loop[0]; f < loop[1]; f++) steps.push(change(flat.get(f)!, flat.get(f + 1)!))
    steps.sort((x, y) => x - y)
    const usual = steps.length ? steps[Math.floor(steps.length / 2)]! : 0
    const wrap = change(flat.get(loop[1])!, flat.get(loop[0])!)
    const first = flat.get(a.frames[0])!
    let motion = 0
    for (const png of flat.values()) motion = Math.max(motion, change(first, png))

    // The strip.
    const picked = stripFrames(a.frames, loop, opts.strip ?? 12)
    const cols = Math.max(1, Math.min(opts.cols ?? 6, picked.length))
    const rows = Math.ceil(picked.length / cols)
    const cellW = size
    const cellH = crop ? Math.round((crop.height * size) / crop.width) : height
    const sheet = new PNG({
      width: GAP + cols * (cellW + GAP),
      height: GAP + rows * (cellH + BAND + GAP),
    })
    fill(sheet, 0, 0, sheet.width, sheet.height, [60, 56, 52])
    picked.forEach((f, i) => {
      const x0 = GAP + (i % cols) * (cellW + GAP)
      const y0 = GAP + Math.floor(i / cols) * (cellH + BAND + GAP)
      let cell = flat.get(f)!
      if (crop) {
        const k = size / crop.width
        const big = PNG.sync.read(
          rasterise(
            poseSvg(doc, poses.get(f)!, { layer: 'beauty', mirror }),
            Math.round(doc.width * k),
          ),
        )
        let win: PNG = big
        if (tint) {
          const mask = PNG.sync.read(
            rasterise(
              poseSvg(doc, poses.get(f)!, { layer: 'mask', mirror }),
              Math.round(doc.width * k),
            ),
          )
          win = tintFrame(big, mask, tint)
        }
        const flatWin = flatten(win, bg)
        cell = new PNG({ width: cellW, height: cellH })
        PNG.bitblt(
          flatWin,
          cell,
          Math.round(crop.x * k),
          Math.round(crop.y * k),
          cellW,
          cellH,
          0,
          0,
        )
      }
      blit(sheet, cell, x0, y0)
      const inLoop = f >= loop[0] && f <= loop[1]
      fill(sheet, x0, y0 + cellH, cellW, BAND, inLoop ? [59, 110, 168] : [30, 28, 26])
      stamp(sheet, String(f), x0 + 8, y0 + cellH + 8, 4)
    })
    const strip = join(out, `${a.name}.strip.png`)
    writeFileSync(strip, PNG.sync.write(sheet))

    // The clip: intro, the loop twice, exit.
    const order: number[] = []
    for (let f = a.frames[0]; f < loop[0]; f++) order.push(f)
    for (let pass = 0; pass < 2; pass++) for (let f = loop[0]; f <= loop[1]; f++) order.push(f)
    for (let f = loop[1] + 1; f <= a.frames[1]; f++) order.push(f)
    const sequence = order.map((f) => bytes.get(f)!)
    const entry: ActionMotion = {
      name: a.name,
      frames: a.frames,
      loop,
      usual,
      wrap,
      seam: wrap > Math.max(4 * usual, 0.75),
      motion,
      issues: issuesForAction(doc, keys, a).map((i) => i.message),
      stripFrames: picked,
      strip,
      seconds: 0,
    }
    if (video) {
      entry.clip = join(out, `${a.name}.mp4`)
      encode(ffmpeg, sequence, file.fps, entry.clip)
      everything.push(...sequence)
    }
    entry.seconds = (performance.now() - ta) / 1000
    report.actions.push(entry)
  }
  if (video && everything.length > 0) {
    report.all = join(out, 'all.mp4')
    encode(ffmpeg, everything, file.fps, report.all)
  }
  writeFileSync(report.report, reportMarkdown(report))
  report.seconds = (performance.now() - t0) / 1000
  return report
}

function reportMarkdown(r: MotionReport): string {
  const rel = (p: string) => p.slice(r.out.length + 1).replace(/\\/g, '/')
  const source = relative(process.cwd(), r.src).replace(/\\/g, '/') || r.src
  const lines = [
    `# ${r.actions.map((a) => a.name).join(', ')} in motion`,
    '',
    `Straight from \`${source}\` through the puppet renderer at ${r.width}x${r.height}, ${r.fps} fps${r.tint ? `, tint ${r.tint}` : ''}; no pack, no Chrome. Each clip plays the intro, the loop twice and the exit. On a strip the loop frames sit on a blue band.`,
    '',
    '| Action | Frames | Loop | Usual step | Loop wrap | Motion | Seam? |',
    '|---|---|---|---|---|---|---|',
    ...r.actions.map(
      (a) =>
        `| ${a.name} | ${a.frames[0]}..${a.frames[1]} | ${a.loop[0]}..${a.loop[1]} | ${a.usual.toFixed(3)} | ${a.wrap.toFixed(3)} | ${a.motion.toFixed(2)} | ${a.seam ? '**yes**' : 'no'} |`,
    ),
    '',
    'Usual step: the median change between consecutive loop frames (mean absolute RGB, 0..255). Loop wrap: the change from the last loop frame to the first. Motion: the largest change from the first frame. A wrap over four times the usual step is flagged.',
    '',
  ]
  const broken = r.actions.filter((a) => a.issues.length > 0)
  if (broken.length > 0) {
    lines.push('## Motion rules broken', '')
    for (const a of broken) for (const i of a.issues) lines.push(`- **${a.name}:** ${i}`)
    lines.push('')
  }
  if (r.all) lines.push(`## All together`, '', `![all](${rel(r.all)})`, '')
  for (const a of r.actions) {
    lines.push(`## ${a.name}`, '')
    if (a.clip) lines.push(`![${a.name}](${rel(a.clip)})`, '')
    lines.push(`Frames ${a.stripFrames.join(', ')}:`, '', `![${a.name} strip](${rel(a.strip)})`, '')
  }
  return lines.join('\n')
}

function printReport(r: MotionReport): void {
  const lines = [
    `${r.actions.length} actions at ${r.width}x${r.height}${r.tint ? `, tint ${r.tint}` : ''}: ${r.out} in ${r.seconds.toFixed(1)} s`,
  ]
  for (const a of r.actions) {
    lines.push(
      `  ${a.name}: frames ${a.frames[0]}..${a.frames[1]}, loop ${a.loop[0]}..${a.loop[1]}; usual step ${a.usual.toFixed(3)}, wrap ${a.wrap.toFixed(3)}${a.seam ? ' SEAM' : ''}, motion ${a.motion.toFixed(2)} (${a.seconds.toFixed(1)} s)`,
    )
    for (const i of a.issues) lines.push(`    RULE ${i}`)
  }
  lines.push(`  report: ${r.report}`)
  process.stdout.write(lines.join('\n') + '\n')
}

export function main(argv: string[]): number {
  const args = [...argv]
  const flag = (name: string) => {
    const i = args.indexOf(name)
    if (i < 0) return undefined
    const v = args[i + 1]
    args.splice(i, 2)
    return v
  }
  const bool = (name: string) => {
    const i = args.indexOf(name)
    if (i < 0) return false
    args.splice(i, 1)
    return true
  }
  const opts: MotionOptions = {}
  const out = flag('--out')
  const only = flag('--only')
  const size = flag('--size')
  const tint = flag('--tint')
  const strip = flag('--strip')
  const cols = flag('--cols')
  const crop = flag('--crop')
  if (out) opts.out = out
  if (only)
    opts.only = only
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  if (size) opts.size = Number(size)
  if (tint) opts.tint = tint
  if (strip) opts.strip = Number(strip)
  if (cols) opts.cols = Number(cols)
  if (crop) {
    const n = crop.split(';').map(Number)
    if (n.length !== 4 || n.some((v) => !Number.isFinite(v))) {
      process.stderr.write('--crop takes x;y;width;height\n')
      return 2
    }
    opts.crop = { x: n[0]!, y: n[1]!, width: n[2]!, height: n[3]! }
  }
  opts.mirror = bool('--mirror')
  if (bool('--no-video')) opts.video = false
  const src = args[0]
  if (!src || args.length !== 1) {
    process.stderr.write(
      'usage: node scripts/puppet/motion.ts <src> [--out dir] [--only a,b] [--size 480] [--tint #rrggbb|none] [--strip 12] [--cols 6] [--mirror] [--crop x;y;w;h] [--no-video]\n',
    )
    return 2
  }
  try {
    printReport(motionCheck(src, opts))
    return 0
  } catch (e) {
    if (e instanceof PuppetError) {
      process.stderr.write(`${e.message}\n`)
      return 1
    }
    throw e
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2))
}
