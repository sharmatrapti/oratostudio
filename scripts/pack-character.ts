#!/usr/bin/env node
// pack-character (spec 07, 9.1; WP 2.4): turn a character's PNG sequences into the folder the
// renderer plays. Input is a source folder:
//
//   <src>/actions.yaml                         the action map in Blender frames (template in
//                                              scripts/blender/actions.yaml)
//   <src>/render/beauty/<action>/<frame>.png   straight-alpha RGBA, one folder per action
//   <src>/render/mask/<action>/<frame>.png     the tint zone (white with alpha, or opaque
//                                              greyscale), only when actions.yaml has a tint
//   <src>/LICENSE                              copied into the package
//
// Output is the character folder: info.json, high/mid/low.webm (VP9 with alpha), the matching
// *.<mask>.webm when there is a tint, thumbnail.png, LICENSE and pack-report.json.
//
// Before anything is encoded a validation pass reads every frame: each action must start and
// end on the home pose (the first frame of the default action) with the feet on the ground
// line, loops must wrap without a jump, and the feet must not jump between frames. Errors stop
// the pack (unless --force); warnings are reported. The report gives file sizes.
//
//   node scripts/pack-character.ts <src> [--out <folder>] [--sizes high,mid,low] [--crf 24]
//                                  [--keyframes 30] [--only idle,talk] [--check] [--force]
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import { findFfmpeg } from '@oratostudio/render-host'
import {
  CharacterTravel,
  nearest,
  parseCharacterInfo,
  type CharacterInfoT,
} from '@oratostudio/scene-schema'

// Plain class fields: Node runs this file by stripping types, which has no parameter properties.
export class PackError extends Error {
  readonly report: PackReport | undefined
  constructor(message: string, report?: PackReport) {
    super(message)
    this.name = 'PackError'
    this.report = report
  }
}

// ---- actions.yaml

const FrameRange = z
  .tuple([z.number().int().min(0), z.number().int().min(0)])
  .refine(([a, b]) => b >= a, { message: 'the last frame must not come before the first' })

const ActionEntry = z
  .object({
    frames: FrameRange,
    loop: FrameRange.optional(),
    default: z.boolean().optional(),
    /**
     * Also pack this action for speaking (D18): with the mouth `moving`, `still`, or both; one
     * left out is the action as drawn. The frames are in <action>.moving/ and <action>.still/,
     * with the same numbers and the same body.
     */
    speech: z
      .array(z.enum(['moving', 'still']))
      .min(1)
      .refine((s) => new Set(s).size === s.length, 'name each mouth once')
      .optional(),
    crop: z
      .object({
        x: z.number().min(0),
        y: z.number().min(0),
        width: z.number().positive(),
        height: z.number().positive(),
      })
      .optional(),
    /** The action walks: source pixels over intro, loop and exit, seconds until she stands (WP 2.14). */
    travel: CharacterTravel.optional(),
    /** Drawn by this module of the source folder instead of posed from puppet.svg (WP 2.14). */
    drawn: z
      .string()
      .regex(/^[\w/-]+\.mjs$/, 'name a .mjs file inside the source folder')
      .optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    if (a.loop && (a.loop[0] < a.frames[0] || a.loop[1] > a.frames[1])) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['loop'],
        message: `loop ${a.loop[0]}..${a.loop[1]} must lie inside frames ${a.frames[0]}..${a.frames[1]}`,
      })
    }
  })

export const ActionsFile = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9-]*$/, 'lower case letters, digits and dashes'),
    fps: z.number().int().positive(),
    size: z.union([
      z.number().int().positive(),
      z.object({ width: z.number().int().positive(), height: z.number().int().positive() }),
    ]),
    facing: z.enum(['left', 'right']).optional(),
    /** Feet row in px from the top, or 'auto': measured from the home pose (the default). */
    groundY: z.union([z.number().min(0), z.literal('auto')]).optional(),
    seatY: z.number().min(0).optional(),
    tint: z.object({ mask: z.string().regex(/^[a-z0-9-]+$/), default: z.string() }).optional(),
    encode: z
      .object({
        crf: z.number().int().min(0).max(63).optional(),
        keyframes: z.number().int().positive().optional(),
      })
      .strict()
      .optional(),
    actions: z
      .record(ActionEntry)
      .refine((a) => Object.keys(a).length > 0, 'a character needs at least one action'),
  })
  .strict()

export type ActionsFileT = z.infer<typeof ActionsFile>

function issues(e: z.ZodError): string[] {
  return e.issues.map((i) => {
    const path = i.path.map((p) => (typeof p === 'number' ? `[${p}]` : p)).join('.')
    return path ? `${path}: ${i.message}` : i.message
  })
}

/** Read and check actions.yaml; messages name the field (`actions.wave.loop: ...`). */
export function readActionsFile(file: string): ActionsFileT {
  let raw: unknown
  try {
    raw = parseYaml(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new PackError(`${basename(file)}: not valid YAML: ${(e as Error).message}`)
  }
  const r = ActionsFile.safeParse(raw)
  if (!r.success) throw new PackError(`${basename(file)}:\n  ${issues(r.error).join('\n  ')}`)
  return r.data
}

// ---- plan: Blender frames to video seconds

export interface PlannedAction {
  name: string
  /** Blender frames, both ends included. */
  frames: [number, number]
  loop: [number, number]
  count: number
  /** First frame of this action in the packed video. */
  offset: number
  default: boolean
}

export interface PackPlan {
  file: ActionsFileT
  width: number
  height: number
  actions: PlannedAction[]
  /** The second versions for speaking, after every action; `name` is the folder, wave.moving. */
  speech: (PlannedAction & { of: string; mouth: 'moving' | 'still' })[]
  totalFrames: number
  info: CharacterInfoT
}

const r6 = (n: number) => Math.round(n * 1e6) / 1e6

/** Lay the actions end to end in file order and build the info.json they make. */
export function planPack(file: ActionsFileT): PackPlan {
  const width = typeof file.size === 'number' ? file.size : file.size.width
  const height = typeof file.size === 'number' ? file.size : file.size.height
  const names = Object.keys(file.actions)
  const marked = names.filter((n) => file.actions[n]!.default)
  if (marked.length > 1) {
    throw new PackError(`actions: only one action can be the default; found ${marked.join(', ')}`)
  }
  const def = marked[0] ?? names[0]!
  let offset = 0
  const actions: PlannedAction[] = names.map((name) => {
    const a = file.actions[name]!
    const count = a.frames[1] - a.frames[0] + 1
    const p: PlannedAction = {
      name,
      frames: a.frames,
      loop: a.loop ?? a.frames,
      count,
      offset,
      default: name === def,
    }
    offset += count
    return p
  })
  // After every action, so no existing action moves in the video when one learns to speak.
  const speech = actions.flatMap((p) =>
    (file.actions[p.name]!.speech ?? []).map((mouth) => {
      const twin = { ...p, name: `${p.name}.${mouth}`, of: p.name, mouth, offset, default: false }
      offset += p.count
      return twin
    }),
  )
  const fps = file.fps
  const sec = (f: number) => r6(f / fps)
  const info: CharacterInfoT = {
    name: file.name,
    fps,
    size: { width, height },
    ...(file.facing ? { facing: file.facing } : {}),
    ...(typeof file.groundY === 'number' ? { groundY: file.groundY } : {}),
    ...(file.seatY !== undefined ? { seatY: file.seatY } : {}),
    ...(file.tint ? { tint: file.tint } : {}),
    actions: Object.fromEntries(
      actions.map((p) => {
        const a = file.actions[p.name]!
        const loopStart = p.offset + (p.loop[0] - p.frames[0])
        const loopEnd = p.offset + (p.loop[1] - p.frames[0]) + 1
        return [
          p.name,
          {
            start: sec(p.offset),
            end: sec(p.offset + p.count),
            loop: { start: sec(loopStart), end: sec(loopEnd) },
            ...(a.crop ? { crop: a.crop } : {}),
            ...(a.travel ? { travel: a.travel } : {}),
            ...(p.default ? { default: true } : {}),
            ...(a.speech
              ? {
                  speech: Object.fromEntries(
                    speech.filter((x) => x.of === p.name).map((x) => [x.mouth, sec(x.offset)]),
                  ),
                }
              : {}),
          },
        ]
      }),
    ),
  }
  const checked = parseCharacterInfo(info)
  if (!checked.ok)
    throw new PackError(`info.json would be invalid:\n  ${checked.errors.join('\n  ')}`)
  return { file, width, height, actions, speech, totalFrames: offset, info: checked.info }
}

// ---- frames on disk

export type Layer = 'beauty' | 'mask'

/** The PNGs of one action, in frame order; the folder must hold exactly frames[0]..frames[1]. */
export function listFrames(renderDir: string, layer: Layer, a: PlannedAction): string[] {
  const dir = join(renderDir, layer, a.name)
  if (!existsSync(dir)) {
    throw new PackError(`${layer}/${a.name}: no folder at ${dir}`)
  }
  const pngs = readdirSync(dir)
    .filter((f) => /^\d+\.png$/i.test(f))
    .map((f) => ({ f, n: parseInt(f, 10) }))
    .sort((x, y) => x.n - y.n)
  const want: number[] = []
  for (let n = a.frames[0]; n <= a.frames[1]; n++) want.push(n)
  const have = new Set(pngs.map((p) => p.n))
  const missing = want.filter((n) => !have.has(n))
  if (missing.length > 0) {
    const shown = missing.slice(0, 5).join(', ') + (missing.length > 5 ? ', ...' : '')
    throw new PackError(
      `${layer}/${a.name}: ${missing.length} of ${a.count} frames missing (${shown}); actions.yaml says frames ${a.frames[0]}..${a.frames[1]}`,
    )
  }
  return want.map((n) => join(dir, pngs.find((p) => p.n === n)!.f))
}

// ---- validation pass

export interface ValidateOptions {
  /**
   * Share of the character (the home pose's opaque pixels) that may differ from the home pose
   * at an action's ends. Default 0.25%: a mouth left open on a full-body character is more.
   */
  homeTolerance?: number
  /** Feet off the ground line at an action's ends, px. Default max(2, 0.4% of the height). */
  groundTolerance?: number
  /** A move of the feet between two frames counted as a jump, px. Default 2% of the height. */
  jumpTolerance?: number
}

export interface Problem {
  action: string
  /** Blender frame(s) the problem is at. */
  frames: number[]
  message: string
}

export interface ValidationResult {
  errors: Problem[]
  warnings: Problem[]
  /** Lowest opaque row of the home pose, px from the top. */
  homeGround: number | null
  /** Opaque pixels of the home pose; differences are shares of this area. */
  homeArea: number
  /** Per action: difference from the home pose at the first and last frame, and at the loop wrap. */
  actions: {
    name: string
    startDiff: number
    endDiff: number
    loopSeam: number
    /** Everything drawn over the action's frames, in source pixels (`bounds` in info.json). */
    bounds: Rect | null
  }[]
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

const COMPARE_MAX = 540

interface Frame {
  png: PNG
  small: Uint8Array
  sw: number
  sh: number
  area: number
  ground: number | null
  bounds: Rect | null
}

/**
 * Box-filter an RGBA frame down to at most COMPARE_MAX on its long side, composited on grey so
 * transparent and black differ. Also counts the opaque pixels at that size.
 */
function downsample(png: PNG): { data: Uint8Array; w: number; h: number; area: number } {
  const k = Math.max(1, Math.ceil(Math.max(png.width, png.height) / COMPARE_MAX))
  const w = Math.floor(png.width / k)
  const h = Math.floor(png.height / k)
  const out = new Uint8Array(w * h * 4)
  const src = png.data
  let area = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let dy = 0; dy < k; dy++) {
        let i = ((y * k + dy) * png.width + x * k) * 4
        for (let dx = 0; dx < k; dx++, i += 4) {
          const al = src[i + 3]!
          r += src[i]! * al
          g += src[i + 1]! * al
          b += src[i + 2]! * al
          a += al
        }
      }
      const o = (y * w + x) * 4
      const n = k * k
      // Composite on mid grey so a transparent pixel and a black one differ.
      out[o] = Math.round((r / 255 + (128 * (n * 255 - a)) / 255) / n)
      out[o + 1] = Math.round((g / 255 + (128 * (n * 255 - a)) / 255) / n)
      out[o + 2] = Math.round((b / 255 + (128 * (n * 255 - a)) / 255) / n)
      out[o + 3] = 255
      if (a >= 128 * n) area++
    }
  }
  return { data: out, w, h, area }
}

/** The rectangle of the opaque pixels (alpha >= 128); its last row is where the feet are. */
export function opaqueRect(png: PNG): Rect | null {
  const { width, height, data } = png
  let x0 = width
  let x1 = -1
  let y0 = -1
  let y1 = -1
  for (let y = 0; y < height; y++) {
    const row = y * width * 4 + 3
    let a = 0
    while (a < width && data[row + a * 4]! < 128) a++
    if (a === width) continue
    let b = width - 1
    while (data[row + b * 4]! < 128) b--
    if (y0 < 0) y0 = y
    y1 = y
    x0 = Math.min(x0, a)
    x1 = Math.max(x1, b)
  }
  return y0 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }
}

/** The smallest rectangle holding both. */
export function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a || !b) return a ?? b
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}

function load(file: string, width: number, height: number): Frame {
  let png: PNG
  try {
    png = PNG.sync.read(readFileSync(file))
  } catch (e) {
    throw new PackError(`${file}: not a readable PNG (${(e as Error).message})`)
  }
  if (png.width !== width || png.height !== height) {
    throw new PackError(
      `${file}: ${png.width}x${png.height}, but actions.yaml says ${width}x${height}`,
    )
  }
  const s = downsample(png)
  const bounds = opaqueRect(png)
  const ground = bounds ? bounds.y + bounds.height - 1 : null
  return { png, small: s.data, sw: s.w, sh: s.h, area: s.area, ground, bounds }
}

/** Pixels that differ between two frames, as a share of `area` (the character's size). */
function diffRatio(a: Frame, b: Frame, area: number): number {
  const n = pixelmatch(a.small, b.small, undefined, a.sw, a.sh, { threshold: 0.1 })
  return n / Math.max(1, area)
}

/** The mouth's share of the frame, each way: a second version may differ only inside a box this big. */
const MOUTH_SHARE = 0.15

/** What differs between an action's frame and the same frame of its second version. */
function mouthChange(a: Frame, b: Frame): 'none' | 'mouth' | 'more' {
  let [x0, y0, x1, y1] = [a.sw, a.sh, -1, -1]
  for (let p = 0; p < a.small.length; p += 4) {
    const d =
      Math.abs(a.small[p]! - b.small[p]!) +
      Math.abs(a.small[p + 1]! - b.small[p + 1]!) +
      Math.abs(a.small[p + 2]! - b.small[p + 2]!)
    if (d <= 6) continue
    const x = (p / 4) % a.sw
    const y = Math.floor(p / 4 / a.sw)
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  if (x1 < 0) return 'none'
  return x1 - x0 + 1 > a.sw * MOUTH_SHARE || y1 - y0 + 1 > a.sh * MOUTH_SHARE ? 'more' : 'mouth'
}

const pct = (r: number) => `${(r * 100).toFixed(2)}%`

/**
 * Read every beauty frame once and check the rules of spec 9.1: every action starts and ends
 * on the home pose with the feet on the ground line; a loop's last frame flows into its first;
 * the feet do not jump between frames; and a second version for speaking (D18) is the action
 * itself but for the mouth, or switching to it would jump.
 */
export function validateFrames(
  plan: PackPlan,
  frames: Map<string, string[]>,
  opts: ValidateOptions = {},
): ValidationResult {
  const { width, height } = plan
  const homeTol = opts.homeTolerance ?? 0.0025
  const groundTol = opts.groundTolerance ?? Math.max(2, Math.round(height * 0.004))
  const jumpTol = opts.jumpTolerance ?? Math.round(height * 0.02)
  const errors: Problem[] = []
  const warnings: Problem[] = []
  const def = plan.actions.find((a) => a.default)!
  const home = load(frames.get(def.name)![0]!, width, height)
  const area = home.area
  const given = typeof plan.file.groundY === 'number' ? plan.file.groundY : undefined
  const ground = given ?? home.ground
  const groundLabel = given !== undefined ? 'groundY' : "the home pose's feet"
  const perAction: ValidationResult['actions'] = []

  if (home.ground === null) {
    errors.push({ action: def.name, frames: [def.frames[0]], message: 'the home pose is empty' })
  }

  for (const a of plan.actions) {
    const files = frames.get(a.name)!
    const twins = plan.speech
      .filter((t) => t.of === a.name)
      .map((t) => ({ name: t.name, files: frames.get(t.name)!, changed: false, wrong: false }))
    let prev: Frame | null = null
    let bounds: Rect | null = null
    let first: Frame | null = null
    let loopFirst: Frame | null = null
    const loopSteps: number[] = []
    let loopSeam = 0
    let startDiff = 0
    let endDiff = 0
    for (let i = 0; i < files.length; i++) {
      const frameNo = a.frames[0] + i
      const f = i === 0 && a.default ? home : load(files[i]!, width, height)
      if (i === 0) first = f
      bounds = union(bounds, f.bounds)
      for (const t of twins) {
        if (t.wrong) continue
        const change = mouthChange(f, load(t.files[i]!, width, height))
        if (change === 'none') continue
        t.changed = true
        if (change === 'mouth') continue
        t.wrong = true
        errors.push({
          action: t.name,
          frames: [frameNo],
          message: `${t.name} differs from ${a.name} in more than the mouth at frame ${frameNo}: switching between them would jump`,
        })
      }
      const inLoop = frameNo >= a.loop[0] && frameNo <= a.loop[1]
      if (frameNo === a.loop[0]) loopFirst = f
      if (prev && inLoop && frameNo > a.loop[0]) loopSteps.push(diffRatio(prev, f, area))
      if (frameNo === a.loop[1] && loopFirst && a.loop[1] > a.loop[0]) {
        loopSeam = diffRatio(f, loopFirst, area)
      }
      if (prev && prev.ground !== null && f.ground !== null) {
        const jump = Math.abs(f.ground - prev.ground)
        if (jump > jumpTol) {
          warnings.push({
            action: a.name,
            frames: [frameNo - 1, frameNo],
            message: `the feet jump ${jump} px between frames ${frameNo - 1} and ${frameNo}`,
          })
        }
      }
      if (i === files.length - 1) {
        startDiff = diffRatio(first!, home, area)
        endDiff = diffRatio(f, home, area)
        for (const [which, fr, no, d] of [
          ['starts', first!, a.frames[0], startDiff],
          ['ends', f, a.frames[1], endDiff],
        ] as const) {
          if (d > homeTol) {
            errors.push({
              action: a.name,
              frames: [no],
              message: `${a.name} ${which} ${pct(d)} of the character away from the home pose (frame ${no}; allowed ${pct(homeTol)}): a cut on a loop boundary would show a seam`,
            })
          }
          if (ground !== null && fr.ground !== null && Math.abs(fr.ground - ground) > groundTol) {
            errors.push({
              action: a.name,
              frames: [no],
              message: `${a.name} ${which} with the feet at row ${fr.ground}, ${Math.abs(fr.ground - ground)} px from ${groundLabel} (${ground})`,
            })
          }
        }
      }
      prev = f
    }
    for (const t of twins) {
      if (t.changed) continue
      errors.push({
        action: t.name,
        frames: [],
        message: `${t.name} is the same as ${a.name} on every frame: the mouth would not change`,
      })
    }
    if (loopSteps.length > 0) {
      const sorted = [...loopSteps].sort((x, y) => x - y)
      const median = sorted[Math.floor(sorted.length / 2)]!
      const allowed = Math.max(4 * median, homeTol)
      if (loopSeam > allowed) {
        warnings.push({
          action: a.name,
          frames: [a.loop[1], a.loop[0]],
          message: `${a.name}'s loop wraps with a ${pct(loopSeam)} change (frame ${a.loop[1]} back to ${a.loop[0]}), where ${pct(allowed)} is allowed (four times its usual frame-to-frame change, at least ${pct(homeTol)}): the loop will visibly jump`,
        })
      }
    }
    perAction.push({ name: a.name, startDiff, endDiff, loopSeam, bounds })
  }
  return { errors, warnings, homeGround: home.ground, homeArea: area, actions: perAction }
}

// ---- encode

export type SizeName = 'high' | 'mid' | 'low'
const SIZE_DIVISOR: Record<SizeName, number> = { high: 1, mid: 2, low: 4 }

export interface PackOptions extends ValidateOptions {
  out?: string
  sizes?: SizeName[]
  crf?: number
  keyframes?: number
  /** Validate only; encode nothing. */
  check?: boolean
  /** Encode even when the validation pass found errors. */
  force?: boolean
  /** Pack only these actions (the default action among them): the art track packs as it grows. */
  only?: string[]
  renderDir?: string
  ffmpeg?: string
}

export interface PackedFile {
  file: string
  bytes: number
  /** Megabytes per minute of character video. */
  mbPerMinute: number
  encodeSeconds: number
}

export interface PackReport {
  name: string
  out: string | null
  frames: number
  seconds: number
  crf: number
  keyframes: number
  files: PackedFile[]
  totalBytes: number
  errors: Problem[]
  warnings: Problem[]
  validation: ValidationResult['actions']
  info: CharacterInfoT
}

function run(cmd: string, args: string[]): void {
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26 })
  if (r.error) throw r.error
  if (r.status !== 0) {
    const tail = (r.stderr ?? '').trim().split(/\r?\n/).slice(-20).join('\n')
    throw new PackError(`${basename(cmd)} exited ${r.status}:\n${tail}`)
  }
}

/** Number the action frames 000000.png onward in one folder, by hard link where possible. */
function sequence(dir: string, files: string[]): void {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  files.forEach((f, i) => {
    const to = join(dir, `${String(i).padStart(6, '0')}.png`)
    try {
      linkSync(f, to)
    } catch {
      copyFileSync(f, to)
    }
  })
}

/** True when every pixel of the PNG is opaque: a greyscale mask whose brightness is its alpha. */
function isOpaque(file: string): boolean {
  const png = PNG.sync.read(readFileSync(file))
  for (let i = 3; i < png.data.length; i += 4) if (png.data[i]! < 255) return false
  return true
}

function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2)
}

function encode(
  ffmpeg: string,
  seqDir: string,
  outFile: string,
  o: {
    fps: number
    width: number
    height: number
    seconds: number
    crf: number
    keyframes: number
    lumaAlpha: boolean
  },
): number {
  const t0 = performance.now()
  const scale = `scale=${o.width}:${o.height}:flags=lanczos`
  // A greyscale mask becomes white with its brightness as alpha, like a rendered one.
  const vf = o.lumaAlpha
    ? `[0:v]format=gray,${scale}[a];color=c=white:s=${o.width}x${o.height}:r=${o.fps}:d=${o.seconds}[w];[w][a]alphamerge,format=yuva420p[v]`
    : `[0:v]${scale},format=yuva420p[v]`
  const part = `${outFile}.part`
  run(ffmpeg, [
    '-y',
    '-loglevel',
    'error',
    '-framerate',
    String(o.fps),
    '-i',
    join(seqDir, '%06d.png'),
    '-filter_complex',
    vf,
    '-map',
    '[v]',
    '-shortest',
    '-c:v',
    'libvpx-vp9',
    '-pix_fmt',
    'yuva420p',
    '-b:v',
    '0',
    '-crf',
    String(o.crf),
    '-auto-alt-ref',
    '0',
    '-g',
    String(o.keyframes),
    '-row-mt',
    '1',
    '-f',
    'webm',
    part,
  ])
  renameSync(part, outFile)
  return (performance.now() - t0) / 1000
}

/** Validate a source folder and, unless told otherwise, encode the character folder. */
/** The actions file with only the named actions, the default among them. */
export function onlyActions(file: ActionsFileT, only: string[]): ActionsFileT {
  const names = Object.keys(file.actions)
  const marked = names.find((n) => file.actions[n]!.default) ?? names[0]!
  const actions: ActionsFileT['actions'] = {}
  for (const name of only) {
    const a = file.actions[name]
    if (!a) {
      const near = nearest(name, names, {})?.value
      throw new PackError(
        `--only ${name}: no such action in actions.yaml${near ? `; nearest is "${near}"` : ''}`,
      )
    }
    actions[name] = a
  }
  if (!actions[marked]) {
    throw new PackError(
      `--only must include the default action ${marked}: the home pose is its first frame`,
    )
  }
  // Keep the file's order, so the packed video runs in actions.yaml order whatever --only says.
  const ordered: ActionsFileT['actions'] = {}
  for (const name of names) if (actions[name]) ordered[name] = actions[name]!
  return { ...file, actions: ordered }
}

export function packCharacter(src: string, opts: PackOptions = {}): PackReport {
  let file = readActionsFile(join(src, 'actions.yaml'))
  if (opts.only) file = onlyActions(file, opts.only)
  const plan = planPack(file)
  const renderDir = opts.renderDir ?? join(src, 'render')
  const packed = [...plan.actions, ...plan.speech]
  const beauty = new Map(packed.map((a) => [a.name, listFrames(renderDir, 'beauty', a)]))
  const mask = file.tint
    ? new Map(packed.map((a) => [a.name, listFrames(renderDir, 'mask', a)]))
    : null
  const v = validateFrames(plan, beauty, opts)
  // The ground line the renderer anchors on is where the feet are drawn, measured on the home
  // pose: feet nearer the camera than the character's centre sit below setup_scene's line.
  if (typeof file.groundY !== 'number' && v.homeGround !== null) plan.info.groundY = v.homeGround
  for (const a of v.actions) if (a.bounds) plan.info.actions[a.name]!.bounds = a.bounds
  const crf = opts.crf ?? file.encode?.crf ?? 24
  const keyframes = opts.keyframes ?? file.encode?.keyframes ?? file.fps
  const out = opts.out ?? join(src, 'packed', file.name)
  const warnings = [...v.warnings]
  if (!existsSync(join(src, 'LICENSE'))) {
    warnings.push({
      action: '',
      frames: [],
      message: 'no LICENSE in the source folder; the package needs one stating ownership (9.1)',
    })
  }
  const report: PackReport = {
    name: file.name,
    out: null,
    frames: plan.totalFrames,
    seconds: r6(plan.totalFrames / file.fps),
    crf,
    keyframes,
    files: [],
    totalBytes: 0,
    errors: v.errors,
    warnings,
    validation: v.actions,
    info: plan.info,
  }
  if (opts.check) return report
  if (v.errors.length > 0 && !opts.force) {
    throw new PackError(
      `validation found ${v.errors.length} error(s); nothing was encoded (--force encodes anyway):\n  ${v.errors.map((e) => e.message).join('\n  ')}`,
      report,
    )
  }

  const ffmpeg = opts.ffmpeg ?? findFfmpeg().path
  mkdirSync(out, { recursive: true })
  const work = join(out, '.seq')
  const order = packed.map((a) => a.name)
  const sizes = opts.sizes ?? ['high', 'mid', 'low']
  const minutes = plan.totalFrames / file.fps / 60
  try {
    const layers: [Layer, Map<string, string[]>, string][] = [['beauty', beauty, '']]
    if (mask && file.tint) layers.push(['mask', mask, `.${file.tint.mask}`])
    for (const [layer, map, suffix] of layers) {
      const seqDir = join(work, layer)
      sequence(
        seqDir,
        order.flatMap((n) => map.get(n)!),
      )
      const lumaAlpha = layer === 'mask' && isOpaque(map.get(order[0]!)![0]!)
      for (const size of sizes) {
        const d = SIZE_DIVISOR[size]
        const name = `${size}${suffix}.webm`
        const seconds = encode(ffmpeg, seqDir, join(out, name), {
          fps: file.fps,
          width: even(plan.width / d),
          height: even(plan.height / d),
          seconds: plan.totalFrames / file.fps,
          crf,
          keyframes,
          lumaAlpha,
        })
        const bytes = statSync(join(out, name)).size
        report.files.push({
          file: name,
          bytes,
          mbPerMinute: Math.round((bytes / 1e6 / minutes) * 10) / 10,
          encodeSeconds: Math.round(seconds * 10) / 10,
        })
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }

  // The home pose, 512 px wide, as the catalogue thumbnail.
  const def = plan.actions.find((a) => a.default)!
  run(ffmpeg, [
    '-y',
    '-loglevel',
    'error',
    '-i',
    beauty.get(def.name)![0]!,
    '-vf',
    'scale=512:-2:flags=lanczos',
    join(out, 'thumbnail.png'),
  ])
  if (existsSync(join(src, 'LICENSE'))) copyFileSync(join(src, 'LICENSE'), join(out, 'LICENSE'))
  writeFileSync(join(out, 'info.json'), JSON.stringify(plan.info, null, 2) + '\n')
  report.out = resolve(out)
  report.totalBytes = report.files.reduce((s, f) => s + f.bytes, 0)
  writeFileSync(join(out, 'pack-report.json'), JSON.stringify(report, null, 2) + '\n')
  return report
}

// ---- command line

function printReport(r: PackReport): void {
  const lines = [`${r.name}: ${r.frames} frames, ${r.seconds} s`]
  for (const f of r.files) {
    lines.push(
      `  ${f.file.padEnd(18)} ${(f.bytes / 1e6).toFixed(2).padStart(8)} MB  ${String(f.mbPerMinute).padStart(6)} MB/min  ${f.encodeSeconds} s`,
    )
  }
  for (const e of r.errors) lines.push(`  error: ${e.message}`)
  for (const w of r.warnings) lines.push(`  warning: ${w.message}`)
  if (r.out) lines.push(`  -> ${r.out}`)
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
  const opts: PackOptions = {}
  const out = flag('--out')
  const sizes = flag('--sizes')
  const only = flag('--only')
  const crf = flag('--crf')
  const keyframes = flag('--keyframes')
  if (out) opts.out = out
  if (sizes) opts.sizes = sizes.split(',') as SizeName[]
  if (only) opts.only = only.split(',')
  if (crf) opts.crf = Number(crf)
  if (keyframes) opts.keyframes = Number(keyframes)
  opts.check = bool('--check')
  opts.force = bool('--force')
  const src = args[0]
  if (!src) {
    process.stderr.write(
      'usage: node scripts/pack-character.ts <src> [--out dir] [--sizes high,mid,low] [--crf 24] [--keyframes 30] [--only idle,talk] [--check] [--force]\n',
    )
    return 2
  }
  try {
    const r = packCharacter(src, opts)
    printReport(r)
    return r.errors.length > 0 ? 1 : 0
  } catch (e) {
    if (e instanceof PackError) {
      if (e.report) printReport(e.report)
      process.stderr.write(`${e.message}\n`)
      return 1
    }
    throw e
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2))
}
