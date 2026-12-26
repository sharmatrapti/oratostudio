#!/usr/bin/env node
// render-puppet (spec 07, 9.1, the 2D puppet pipeline; WP 2.6): pose a puppet.svg per frame from
// actions.puppet.yaml and rasterise the beauty and mask PNG sequences that pack-character.ts
// takes. Input is a character's source folder:
//
//   <src>/actions.yaml            the action map in Blender frames (as for Blender)
//   <src>/puppet.svg              the drawing in the home pose, parts with pivots
//   <src>/actions.puppet.yaml     the keys per action
//   <src>/LICENSE                 copied beside the renders when --out is elsewhere
//
// Output is <out>/render/beauty/<action>/NNNN.png and, with a tint, <out>/render/mask/...
//
//   node scripts/puppet/render-puppet.ts <src> [--out <folder>] [--size <px>] [--only a,b]
//                                        [--still <action>:<frame>] [--mirror] [--check] [--force] [--force]
//
// --size renders small for a quick look (a separate --out, with actions.yaml scaled to it, as
// the Blender exporter does). --still renders one posed frame (and its mask) into <out>/stills/
// for review; --mirror flips it as the right slot would. --check poses every frame and writes
// nothing. A broken motion rule (a sliding foot, a joint past its limit, her weight off her feet)
// stops the render unless --force is given; --check only lists them.
import { Resvg } from '@resvg/resvg-js'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readSideBody } from './body/human.ts'
import { drawnIssues, loadDrawn, maskOf } from './drawn.ts'
import { nearest } from '@oratostudio/scene-schema'
import { PackError, readActionsFile, type ActionsFileT } from '../pack-character.ts'
import {
  issuesForAction,
  posesForAction,
  readPuppetKeys,
  speechPoses,
  type ActionRange,
  type PuppetKeysT,
} from './keys.ts'
import {
  parsePuppet,
  poseSvg,
  PuppetError,
  type Layer,
  type Pose,
  type PuppetDoc,
} from './puppet-svg.ts'

export interface RenderOptions {
  /** Folder to render into; default the source folder itself. */
  out?: string
  /** Render width in px; default the drawing's own size. Needs a separate out. */
  size?: number
  /** Only these actions. */
  only?: string[]
  /** One posed frame for review, written under <out>/stills/. */
  still?: { action: string; frame: number }
  /** Flip the still as the right slot would. */
  mirror?: boolean
  /** Pose everything, write nothing. */
  check?: boolean
  /** Render although a motion rule is broken (spec 9.1). */
  force?: boolean
}

export interface RenderedAction {
  name: string
  frames: [number, number]
  count: number
}

export interface RenderReport {
  src: string
  out: string
  renderDir: string
  width: number
  height: number
  layers: Layer[]
  actions: RenderedAction[]
  frames: number
  files: number
  stills: string[]
  /** Motion rules broken (spec 9.1), one line each; filled by --check. */
  issues: string[]
  /** What the puppet has not declared for the motion rules (limits, weight map, follow weights). */
  missing: string[]
  seconds: number
}

export interface LoadedPuppet {
  file: ActionsFileT
  doc: PuppetDoc
  keys: PuppetKeysT
  actions: ActionRange[]
}

function sizeOf(file: ActionsFileT): { width: number; height: number } {
  return typeof file.size === 'number' ? { width: file.size, height: file.size } : file.size
}

/** Read the three source files and check they agree. */
export function loadPuppet(src: string): LoadedPuppet {
  const file = readActionsFile(join(src, 'actions.yaml'))
  const svgPath = join(src, 'puppet.svg')
  if (!existsSync(svgPath)) throw new PuppetError(`no puppet.svg in ${src}`)
  const doc = parsePuppet(readFileSync(svgPath, 'utf8'))
  const size = sizeOf(file)
  if (doc.width !== size.width || doc.height !== size.height) {
    throw new PuppetError(
      `puppet.svg is ${doc.width}x${doc.height} but actions.yaml says size ${size.width}x${size.height}`,
    )
  }
  const keysPath = join(src, 'actions.puppet.yaml')
  if (!existsSync(keysPath)) throw new PuppetError(`no actions.puppet.yaml in ${src}`)
  const keys = readPuppetKeys(keysPath)
  const actions: ActionRange[] = Object.entries(file.actions).map(([name, a]) => ({
    name,
    frames: a.frames,
    ...(a.loop ? { loop: a.loop } : {}),
  }))
  return { file, doc, keys, actions }
}

/** Rasterise an SVG string to PNG bytes, optionally scaled to a width. */
export function rasterise(svg: string, width?: number): Buffer {
  // No system font scan: the puppet draws no text, and the scan costs far more than the render.
  const r = new Resvg(svg, {
    font: { loadSystemFonts: false },
    ...(width ? { fitTo: { mode: 'width' as const, value: width } } : {}),
  })
  return r.render().asPng()
}

function scaledActionsYaml(text: string, from: number, to: number): string {
  const k = to / from
  let out = text.replace(/^size:.*$/m, `size: ${to} # overridden by render-puppet.ts --size`)
  for (const key of ['groundY', 'seatY']) {
    out = out.replace(new RegExp(`^${key}:\\s*([\\d.]+).*$`, 'm'), (_m, v: string) => {
      return `${key}: ${Math.round(Number(v) * k)} # scaled to --size ${to}`
    })
  }
  return out
}

function pad(n: number): string {
  return String(n).padStart(4, '0')
}

/** Render a source folder. Returns what was written. */
export function renderPuppet(src: string, opts: RenderOptions = {}): RenderReport {
  const t0 = performance.now()
  src = resolve(src)
  const { file, doc, keys, actions } = loadPuppet(src)
  const out = resolve(opts.out ?? src)
  const size = sizeOf(file)
  if (opts.size !== undefined && out === src) {
    throw new PuppetError(
      '--size would overwrite your actions.yaml: give a separate --out for a small try',
    )
  }
  if (opts.size !== undefined && opts.size % 2 !== 0) {
    throw new PuppetError(`--size ${opts.size}: give an even number of pixels, for the VP9 encode`)
  }
  const layers: Layer[] = file.tint ? ['beauty', 'mask'] : ['beauty']
  const width = opts.size ?? size.width
  const height = Math.round((size.height * width) / size.width)
  let chosen = actions
  if (opts.only) {
    chosen = opts.only.map((name) => {
      const a = actions.find((x) => x.name === name)
      if (!a) {
        const near = nearest(
          name,
          actions.map((x) => x.name),
          {},
        )?.value
        throw new PuppetError(
          `--only ${name}: no such action in actions.yaml${near ? `; nearest is "${near}"` : ''}`,
        )
      }
      return a
    })
  }
  const renderDir = join(out, 'render')
  const report: RenderReport = {
    src,
    out,
    renderDir,
    width,
    height,
    layers,
    actions: [],
    frames: 0,
    files: 0,
    stills: [],
    issues: [],
    missing: [
      ...(Object.keys(keys.limits).length === 0 ? ['limits'] : []),
      ...(keys.balance ? [] : ['balance']),
      ...(Object.keys(keys.follow.weights).length === 0 ? ['follow.weights'] : []),
    ],
    seconds: 0,
  }
  const write = (dir: string, name: string, pose: Pose, mirror = false): string[] => {
    const files: string[] = []
    for (const layer of layers) {
      const svg = poseSvg(doc, pose, { layer, mirror })
      const png = rasterise(svg, opts.size)
      const target =
        layer === 'beauty' ? join(dir, `${name}.png`) : join(dir, `${name}.${file.tint!.mask}.png`)
      mkdirSync(dir, { recursive: true })
      writeFileSync(target, png)
      files.push(target)
    }
    return files
  }
  if (opts.still) {
    const a = actions.find((x) => x.name === opts.still!.action)
    if (!a) {
      const near = nearest(
        opts.still.action,
        actions.map((x) => x.name),
        {},
      )?.value
      throw new PuppetError(
        `--still ${opts.still.action}: no such action${near ? `; nearest is "${near}"` : ''}`,
      )
    }
    const f = opts.still.frame
    if (f < a.frames[0] || f > a.frames[1]) {
      throw new PuppetError(
        `--still ${a.name}:${f}: ${a.name} runs frames ${a.frames[0]}..${a.frames[1]}`,
      )
    }
    const pose = posesForAction(doc, keys, a).get(f)!
    if (!opts.check) {
      const name = `${a.name}-${pad(f)}${opts.mirror ? '-mirror' : ''}`
      report.stills = write(join(out, 'stills'), name, pose, opts.mirror ?? false)
      report.files = report.stills.length
    }
    report.seconds = (performance.now() - t0) / 1000
    return report
  }
  if (!opts.check && out !== src) {
    mkdirSync(out, { recursive: true })
    const text = readFileSync(join(src, 'actions.yaml'), 'utf8')
    writeFileSync(
      join(out, 'actions.yaml'),
      opts.size ? scaledActionsYaml(text, size.width, opts.size) : text,
    )
    if (existsSync(join(src, 'LICENSE'))) copyFileSync(join(src, 'LICENSE'), join(out, 'LICENSE'))
  }
  for (const a of chosen) {
    const entry = file.actions[a.name]!
    if (entry.drawn) {
      const drawn = loadDrawn(join(src, entry.drawn))
      const count = a.frames[1] - a.frames[0] + 1
      report.actions.push({ name: a.name, frames: a.frames, count })
      report.frames += count
      const bodyFile = join(dirname(join(src, entry.drawn)), 'body.json')
      const sideBody = existsSync(bodyFile) ? readSideBody(bodyFile) : undefined
      const broken = drawnIssues(drawn, a, entry.travel, file.fps, sideBody).map(
        (m) => `${a.name}: ${m}`,
      )
      if (!sideBody && drawn.body) {
        broken.push(
          `${a.name}: no body file beside the drawing (body.json), so her joints and balance are not checked`,
        )
      }
      report.issues.push(...broken)
      if (opts.check) continue
      if (broken.length > 0 && !opts.force) {
        throw new PuppetError(
          `motion rules broken (spec 07, 9.1); fix ${entry.drawn}, or pass --force to render anyway:\n  ${broken.join('\n  ')}`,
        )
      }
      for (let i = 0; i < count; i++) {
        const svg = drawn.frame(i)
        for (const layer of layers) {
          const dir = join(renderDir, layer, a.name)
          mkdirSync(dir, { recursive: true })
          const text =
            svg === null
              ? poseSvg(doc, { parts: new Map(), shapes: new Map() }, { layer })
              : layer === 'mask'
                ? maskOf(svg)
                : svg
          writeFileSync(join(dir, `${pad(a.frames[0] + i)}.png`), rasterise(text, opts.size))
          report.files++
        }
      }
      continue
    }
    const poses = posesForAction(doc, keys, a)
    const count = a.frames[1] - a.frames[0] + 1
    report.actions.push({ name: a.name, frames: a.frames, count })
    report.frames += count
    const broken = issuesForAction(doc, keys, a).map((x) => `${a.name}: ${x.message}`)
    report.issues.push(...broken)
    if (opts.check) continue
    // the motion rules are for every action of every character (D17): a broken one stops the
    // render before a frame is written, as a validation error stops the pack
    if (broken.length > 0 && !opts.force) {
      throw new PuppetError(
        `motion rules broken (spec 07, 9.1); fix the keys, or pass --force to render anyway:\n  ${broken.join('\n  ')}`,
      )
    }
    const speaking = (file.actions[a.name]!.speech ?? []).map((mouth) => ({
      mouth,
      poses: speechPoses(doc, keys, poses, mouth),
    }))
    for (let f = a.frames[0]; f <= a.frames[1]; f++) {
      const pose = poses.get(f)!
      for (const layer of layers) {
        const dir = join(renderDir, layer, a.name)
        mkdirSync(dir, { recursive: true })
        const png = rasterise(poseSvg(doc, pose, { layer }), opts.size)
        writeFileSync(join(dir, `${pad(f)}.png`), png)
        report.files++
        for (const s of speaking) {
          const other = join(renderDir, layer, `${a.name}.${s.mouth}`)
          mkdirSync(other, { recursive: true })
          // The mouth is not in the tint zone, so the mask is the same picture.
          const drawn =
            layer === 'mask' ? png : rasterise(poseSvg(doc, s.poses.get(f)!, { layer }), opts.size)
          writeFileSync(join(other, `${pad(f)}.png`), drawn)
          report.files++
        }
      }
    }
  }
  report.seconds = (performance.now() - t0) / 1000
  return report
}

function printReport(r: RenderReport): void {
  const lines = [
    `${r.frames} frames in ${r.actions.length} actions at ${r.width}x${r.height}, ${r.layers.join(' + ')}: ${r.files} files in ${r.seconds.toFixed(1)} s`,
  ]
  for (const a of r.actions)
    lines.push(`  ${a.name}: frames ${a.frames[0]}..${a.frames[1]} (${a.count})`)
  for (const s of r.stills) lines.push(`  still: ${s}`)
  for (const i of r.issues) lines.push(`  RULE ${i}`)
  if (r.missing.length > 0)
    lines.push(
      `  RULE not checked: actions.puppet.yaml has no ${r.missing.join(', ')} (spec 07, 9.1); a character is not packed without them`,
    )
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
    if (i >= 0) args.splice(i, 1)
    return i >= 0
  }
  const opts: RenderOptions = {}
  const out = flag('--out')
  const size = flag('--size')
  const only = flag('--only')
  const still = flag('--still')
  if (out) opts.out = out
  if (size) opts.size = Number(size)
  if (only) opts.only = only.split(',')
  if (still) {
    const m = still.match(/^([a-z][a-z0-9-]*):(\d+)$/)
    if (!m) {
      process.stderr.write(`--still takes <action>:<frame>, got "${still}"\n`)
      return 2
    }
    opts.still = { action: m[1]!, frame: Number(m[2]) }
  }
  opts.mirror = bool('--mirror')
  opts.check = bool('--check')
  opts.force = bool('--force')
  const src = args[0]
  if (!src) {
    process.stderr.write(
      'usage: node scripts/puppet/render-puppet.ts <src> [--out dir] [--size px] [--only a,b] [--still action:frame] [--mirror] [--check]\n',
    )
    return 2
  }
  try {
    printReport(renderPuppet(src, opts))
    return 0
  } catch (e) {
    if (e instanceof PuppetError || e instanceof PackError) {
      process.stderr.write(`${e.message}\n`)
      return 1
    }
    throw e
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2))
}
