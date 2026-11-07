#!/usr/bin/env node
// review (WP 2.7): a sheet of posed stills for looking at a puppet on the desk. Each cell names
// an action and frame, and may be mirrored, hide the drawing's optional style layers
// (<g data-style="shade">, "outline") and show the tint zone in a colour, multiplied in
// through the mask the way the renderer does. Cells are rasterised at the cell size and laid
// out on a plain background with a caption band under each.
//
//   node scripts/puppet/review.ts <src> --out sheet.png [--cell 540] [--cols 3]
//                                 --cells "idle:1|home, idle:1|flat,hide=shade;outline|tint=#3B6EA8"
//
// A cell is "<action>:<frame>|<caption>[|mirror][|hide=a;b][|tint=#rrggbb]". The sheet is also
// callable as renderSheet() from a script, which is how the acceptance stills are made.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PNG } from 'pngjs'
import { posesForAction } from './keys.ts'
import { poseSvg, PuppetError, shapeName, type Pose } from './puppet-svg.ts'
import { loadPuppet, rasterise } from './render-puppet.ts'

export interface Cell {
  action: string
  frame: number
  caption?: string
  mirror?: boolean
  hide?: string[]
  /** Colour multiplied into the tint zone through the mask, as the renderer does. */
  tint?: string
  /** Shapes shown instead of the pose's, part to shape (the expression sheet). */
  shapes?: Record<string, string>
  /** Show the mask pass itself instead of the beauty frame. */
  mask?: boolean
  /** Another source folder for this cell (a side-by-side of versions). */
  src?: string
  /** A window of the drawing, in its own pixels, scaled to fill the cell (a face close-up). */
  crop?: { x: number; y: number; width: number; height: number }
}

export interface SheetOptions {
  cell?: number
  cols?: number
  background?: string
}

function hex(c: string): [number, number, number] {
  const m = c.trim().match(/^#?([0-9a-f]{6})$/i)
  if (!m) throw new PuppetError(`tint "${c}" is not #rrggbb`)
  const v = parseInt(m[1]!, 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

/** Multiply a colour into the beauty frame where the mask is white (its alpha, or brightness). */
export function tintFrame(beauty: PNG, mask: PNG, colour: string): PNG {
  const [tr, tg, tb] = hex(colour)
  const out = new PNG({ width: beauty.width, height: beauty.height })
  beauty.data.copy(out.data)
  for (let i = 0; i < out.data.length; i += 4) {
    const opaque = mask.data[i + 3]! === 255
    // A rendered mask carries the zone in its alpha; an opaque greyscale one in its brightness.
    const m = (opaque ? mask.data[i]! : mask.data[i + 3]!) / 255
    if (m === 0) continue
    for (const [k, t] of [tr, tg, tb].entries()) {
      const v = out.data[i + k]!
      out.data[i + k] = Math.round(v * (1 - m) + ((v * t) / 255) * m)
    }
  }
  return out
}

/** One cell's pixels at the cell size. */
export function renderCell(src: string, cell: Cell, size: number): PNG {
  const { doc, keys, actions, file } = loadPuppet(cell.src ?? src)
  const a = actions.find((x) => x.name === cell.action)
  if (!a) throw new PuppetError(`cell ${cell.action}:${cell.frame}: no action "${cell.action}"`)
  if (cell.frame < a.frames[0] || cell.frame > a.frames[1]) {
    throw new PuppetError(
      `cell ${cell.action}:${cell.frame}: ${a.name} runs frames ${a.frames[0]}..${a.frames[1]}`,
    )
  }
  const base = posesForAction(doc, keys, a).get(cell.frame)!
  const pose: Pose = { parts: new Map(base.parts), shapes: new Map(base.shapes) }
  for (const [part, shape] of Object.entries(cell.shapes ?? {})) {
    pose.shapes.set(part, shapeName(doc, part, shape))
  }
  const common = { mirror: cell.mirror ?? false, hide: cell.hide ?? [] }
  const crop = cell.crop
  const width = crop ? Math.round((doc.width * size) / crop.width) : size
  const window = (png: PNG): PNG => {
    if (!crop) return png
    const k = width / doc.width
    const out = new PNG({ width: size, height: Math.round(crop.height * k) })
    PNG.bitblt(
      png,
      out,
      Math.round(crop.x * k),
      Math.round(crop.y * k),
      out.width,
      out.height,
      0,
      0,
    )
    return out
  }
  if (cell.mask) {
    if (!file.tint)
      throw new PuppetError(
        `cell ${cell.action}:${cell.frame}: a mask needs a tint in actions.yaml`,
      )
    return window(PNG.sync.read(rasterise(poseSvg(doc, pose, { ...common, layer: 'mask' }), width)))
  }
  const beauty = PNG.sync.read(rasterise(poseSvg(doc, pose, { ...common, layer: 'beauty' }), width))
  if (!cell.tint) return window(beauty)
  if (!file.tint)
    throw new PuppetError(`cell ${cell.action}:${cell.frame}: a tint needs a tint in actions.yaml`)
  const mask = PNG.sync.read(rasterise(poseSvg(doc, pose, { ...common, layer: 'mask' }), width))
  return window(tintFrame(beauty, mask, cell.tint))
}

const CAPTION = 36

// A 5x7 dot font is more than this sheet needs; captions are drawn as a plain band whose text
// the document beside the sheet carries. The band keeps cells apart and holds a colour swatch.
function blit(sheet: PNG, cellPng: PNG, x0: number, y0: number): void {
  for (let y = 0; y < cellPng.height; y++) {
    for (let x = 0; x < cellPng.width; x++) {
      const s = (y * cellPng.width + x) * 4
      const a = cellPng.data[s + 3]! / 255
      if (a === 0) continue
      const d = ((y0 + y) * sheet.width + (x0 + x)) * 4
      for (let k = 0; k < 3; k++) {
        sheet.data[d + k] = Math.round(cellPng.data[s + k]! * a + sheet.data[d + k]! * (1 - a))
      }
      sheet.data[d + 3] = 255
    }
  }
}

function fill(
  sheet: PNG,
  x0: number,
  y0: number,
  w: number,
  h: number,
  rgb: [number, number, number],
): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const d = (y * sheet.width + x) * 4
      sheet.data[d] = rgb[0]
      sheet.data[d + 1] = rgb[1]
      sheet.data[d + 2] = rgb[2]
      sheet.data[d + 3] = 255
    }
  }
}

/** Render the cells into one sheet PNG. Returns the bytes. */
export function renderSheet(src: string, cells: Cell[], opts: SheetOptions = {}): Buffer {
  const size = opts.cell ?? 540
  const cols = Math.max(1, Math.min(opts.cols ?? 3, cells.length))
  const rows = Math.ceil(cells.length / cols)
  const gap = 24
  const cellH = size + CAPTION
  const sheet = new PNG({
    width: gap + cols * (size + gap),
    height: gap + rows * (cellH + gap),
  })
  fill(sheet, 0, 0, sheet.width, sheet.height, hex(opts.background ?? '#e9e4dc'))
  cells.forEach((cell, i) => {
    const x0 = gap + (i % cols) * (size + gap)
    const y0 = gap + Math.floor(i / cols) * (cellH + gap)
    fill(sheet, x0, y0, size, size, [255, 255, 255])
    blit(sheet, renderCell(src, cell, size), x0, y0)
    fill(sheet, x0, y0 + size, size, CAPTION, [60, 56, 52])
    if (cell.tint) fill(sheet, x0 + 8, y0 + size + 8, CAPTION - 16, CAPTION - 16, hex(cell.tint))
  })
  return PNG.sync.write(sheet)
}

export function parseCell(spec: string): Cell {
  const [head, ...rest] = spec.split('|').map((s) => s.trim())
  const m = head?.match(/^([a-z][a-z0-9-]*):(\d+)$/)
  if (!m) throw new PuppetError(`cell "${spec}": starts with <action>:<frame>`)
  const cell: Cell = { action: m[1]!, frame: Number(m[2]) }
  for (const r of rest) {
    if (r === 'mirror') cell.mirror = true
    else if (r === 'mask') cell.mask = true
    else if (r.startsWith('hide=')) cell.hide = r.slice(5).split(';').filter(Boolean)
    else if (r.startsWith('tint=')) cell.tint = r.slice(5)
    else if (r.startsWith('src=')) cell.src = r.slice(4)
    else if (r.startsWith('crop=')) {
      const n = r.slice(5).split(';').map(Number)
      if (n.length !== 4 || n.some((v) => !Number.isFinite(v)) || n[2]! <= 0 || n[3]! <= 0) {
        throw new PuppetError(`cell "${spec}": crop= takes x;y;width;height`)
      }
      cell.crop = { x: n[0]!, y: n[1]!, width: n[2]!, height: n[3]! }
    } else if (r.startsWith('shapes=')) {
      cell.shapes = {}
      for (const pair of r.slice(7).split(';').filter(Boolean)) {
        const [part, shape] = pair.split(':')
        if (!part || !shape)
          throw new PuppetError(`cell "${spec}": shapes= takes part:shape;part:shape`)
        cell.shapes[part] = shape
      }
    } else if (!cell.caption) cell.caption = r
    else
      throw new PuppetError(
        `cell "${spec}": "${r}" is not a caption, mirror, mask, hide=, tint=, crop=, src= or shapes=`,
      )
  }
  return cell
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
  const out = flag('--out')
  const cellsArg = flag('--cells')
  const cell = flag('--cell')
  const cols = flag('--cols')
  const src = args[0]
  if (!src || !out || !cellsArg) {
    process.stderr.write(
      'usage: node scripts/puppet/review.ts <src> --out sheet.png --cells "idle:1|home, idle:1|tint=#3B6EA8" [--cell 540] [--cols 3]\n',
    )
    return 2
  }
  try {
    const cells = cellsArg.split(',').map(parseCell)
    const opts: SheetOptions = {}
    if (cell) opts.cell = Number(cell)
    if (cols) opts.cols = Number(cols)
    const png = renderSheet(src, cells, opts)
    mkdirSync(dirname(resolve(out)), { recursive: true })
    writeFileSync(out, png)
    process.stdout.write(`${out}: ${cells.length} cells\n`)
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
