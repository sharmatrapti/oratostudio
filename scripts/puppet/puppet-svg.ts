// The puppet's drawing (spec 07, 9.1, the 2D puppet pipeline; WP 2.6). puppet.svg is one drawing
// of the character in the home pose. Every movable part is a <g id="part:<name>" data-pivot="x y">;
// parts nest, so a parent's rotation carries its children. Alternative shapes for one part are
// sibling groups <g id="shape:<part>:<name>"> of which one is shown per frame; the first in
// document order is the default. Parts of the tint zone carry data-tint="1".
//
// Posing injects a transform on each part's open tag and hides the shapes not chosen. The mask
// pass recolours: an opaque black background, tint parts white, everything else black, so a hand
// drawn in front of the jacket cuts the mask. Recolouring rewrites fill and stroke attributes
// only, which is why style attributes and <style> blocks are refused.
import { nearest } from '@oratostudio/scene-schema'

function closest(word: string, options: readonly string[]): string | undefined {
  return nearest(word, options, {})?.value
}

export class PuppetError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PuppetError'
  }
}

export interface Pivot {
  x: number
  y: number
}

export interface Part {
  name: string
  pivot: Pivot
  tint: boolean
  /** The enclosing part, or null at the top. */
  parent: string | null
  /** Shape names in document order; the first is the default. */
  shapes: string[]
}

interface Tag {
  /** Index of '<' and the index after '>' in the text. */
  start: number
  end: number
  kind: 'open' | 'close' | 'self' | 'other'
  name: string
  attrs: Map<string, string>
  /** For a <g>: the part it opens, the shape it opens, or neither. */
  part?: string
  shape?: { part: string; name: string }
  /** For every open <g> and self-closing <g>: the tint state inside it. */
  tint?: boolean
}

export interface PuppetDoc {
  text: string
  width: number
  height: number
  parts: Map<string, Part>
  /** Part names in document order. */
  order: string[]
  tags: Tag[]
  /** Index after the <svg ...> open tag. */
  bodyStart: number
}

const TAG = /<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>/g
const ATTR = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

function attrsOf(tag: string): Map<string, string> {
  const m = new Map<string, string>()
  for (const a of tag.matchAll(ATTR)) m.set(a[1]!, a[2] ?? a[3] ?? '')
  return m
}

function parsePivot(part: string, raw: string | undefined): Pivot {
  if (raw === undefined) throw new PuppetError(`part:${part}: needs data-pivot="x y"`)
  const m = raw.trim().match(/^(-?[\d.]+)[\s,]+(-?[\d.]+)$/)
  if (!m) throw new PuppetError(`part:${part}: data-pivot "${raw}" is not two numbers`)
  return { x: Number(m[1]), y: Number(m[2]) }
}

function sizeOf(attrs: Map<string, string>): { width: number; height: number } {
  const num = (v: string | undefined) => {
    if (v === undefined) return undefined
    const n = Number(v.replace(/px$/, ''))
    return Number.isFinite(n) && n > 0 ? n : undefined
  }
  const w = num(attrs.get('width'))
  const h = num(attrs.get('height'))
  if (w && h) return { width: w, height: h }
  const vb = attrs
    .get('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number)
  if (vb && vb.length === 4 && vb[2]! > 0 && vb[3]! > 0) return { width: vb[2]!, height: vb[3]! }
  throw new PuppetError('puppet.svg: the <svg> needs width and height (or a viewBox)')
}

/** Read puppet.svg into parts, shapes and the tag list the poser walks. */
export function parsePuppet(text: string): PuppetDoc {
  if (/<style[\s>]/i.test(text)) {
    throw new PuppetError(
      'puppet.svg: <style> blocks are not supported; use fill and stroke attributes',
    )
  }
  const tags: Tag[] = []
  const parts = new Map<string, Part>()
  const order: string[] = []
  // The stack of open <g> tags: the part each belongs to and whether a transform sits on it.
  const stack: { part: string | null; transform: boolean; tint: boolean }[] = []
  let svg: { width: number; height: number } | null = null
  let bodyStart = -1
  for (const m of text.matchAll(TAG)) {
    const raw = m[0]
    const start = m.index
    const end = start + raw.length
    if (raw.startsWith('<!--')) continue
    const close = raw.startsWith('</')
    const self = raw.endsWith('/>')
    const name = raw.match(/^<\/?([a-zA-Z][\w:-]*)/)![1]!
    const attrs = close ? new Map<string, string>() : attrsOf(raw)
    if (attrs.has('style')) {
      const id = attrs.get('id')
      throw new PuppetError(
        `puppet.svg: <${name}${id ? ` id="${id}"` : ''}> has a style attribute; use fill and stroke attributes`,
      )
    }
    const tag: Tag = { start, end, kind: close ? 'close' : self ? 'self' : 'open', name, attrs }
    if (name === 'svg' && !close && svg === null) {
      svg = sizeOf(attrs)
      bodyStart = end
    }
    if (name === 'g') {
      if (close) {
        stack.pop()
      } else {
        const id = attrs.get('id') ?? ''
        const top = stack[stack.length - 1]
        let partOf = top?.part ?? null
        let tint = top?.tint ?? false
        const hasTransform = attrs.has('transform')
        if (id.startsWith('part:')) {
          const pname = id.slice(5)
          if (!/^[a-z][a-z0-9-]*$/.test(pname)) {
            throw new PuppetError(`part:${pname}: names are lower case letters, digits and dashes`)
          }
          if (parts.has(pname)) throw new PuppetError(`part:${pname}: defined twice`)
          if (hasTransform || stack.some((s) => s.transform)) {
            throw new PuppetError(
              `part:${pname}: it or an enclosing <g> carries a transform; bake it into the shapes`,
            )
          }
          tint = attrs.get('data-tint') === '1'
          parts.set(pname, {
            name: pname,
            pivot: parsePivot(pname, attrs.get('data-pivot')),
            tint,
            parent: partOf,
            shapes: [],
          })
          order.push(pname)
          partOf = pname
          tag.part = pname
        } else if (id.startsWith('shape:')) {
          const m2 = id.match(/^shape:([a-z][a-z0-9-]*):([a-z][a-z0-9-]*)$/)
          if (!m2) throw new PuppetError(`${id}: shape ids are shape:<part>:<name>`)
          const [, sp, sn] = m2
          if (partOf !== sp) {
            throw new PuppetError(
              `${id}: must sit inside part:${sp}${partOf ? `, found in part:${partOf}` : ''}`,
            )
          }
          const p = parts.get(sp!)!
          if (p.shapes.includes(sn!)) throw new PuppetError(`${id}: defined twice`)
          p.shapes.push(sn!)
          tag.shape = { part: sp!, name: sn! }
        }
        tag.tint = tint
        if (!self) stack.push({ part: partOf, transform: hasTransform, tint })
      }
    }
    tags.push(tag)
  }
  if (!svg) throw new PuppetError('puppet.svg: no <svg> element')
  if (parts.size === 0)
    throw new PuppetError('puppet.svg: no parts; a part is <g id="part:<name>" data-pivot="x y">')
  return { text, width: svg.width, height: svg.height, parts, order, tags, bodyStart }
}

export interface PartPose {
  rotate: number
  x: number
  y: number
  scaleX: number
  scaleY: number
}

export const HOME: PartPose = { rotate: 0, x: 0, y: 0, scaleX: 1, scaleY: 1 }

export interface Pose {
  parts: Map<string, PartPose>
  /** The shape shown per part; parts without an entry show their default. */
  shapes: Map<string, string>
  /**
   * Parts redrawn for this frame (a solved limb, WP 2.12): the drawing replaces the part's
   * shapes, and `shade` goes on top of it unless the "shade" style is hidden.
   */
  drawn?: Map<string, { svg: string; shade: string }>
}

export type Layer = 'beauty' | 'mask'

function num(n: number): string {
  const s = n.toFixed(3)
  return s.replace(/\.?0+$/, '') || '0'
}

/** The SVG transform for one part's pose about its pivot (applied right to left). */
export function partTransform(pivot: Pivot, p: PartPose): string {
  return `translate(${num(p.x)} ${num(p.y)}) translate(${num(pivot.x)} ${num(pivot.y)}) rotate(${num(p.rotate)}) scale(${num(p.scaleX)} ${num(p.scaleY)}) translate(${num(-pivot.x)} ${num(-pivot.y)})`
}

export function partName(doc: PuppetDoc, name: string): Part {
  const p = doc.parts.get(name)
  if (p) return p
  const near = closest(name, doc.order)
  throw new PuppetError(`no part "${name}"${near ? `; nearest is "${near}"` : ''}`)
}

export function shapeName(doc: PuppetDoc, part: string, shape: string): string {
  const p = partName(doc, part)
  if (p.shapes.length === 0) throw new PuppetError(`part:${part} has no shapes`)
  if (p.shapes.includes(shape)) return shape
  const near = closest(shape, p.shapes)
  throw new PuppetError(
    `part:${part} has no shape "${shape}"${near ? `; nearest is "${near}"` : ''}`,
  )
}

const COLOUR_ATTR = /\b(fill|stroke|stop-color|flood-color)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

function recolour(tag: string, colour: string): string {
  return tag.replace(COLOUR_ATTR, (whole, attr: string, a?: string, b?: string) => {
    const v = (a ?? b ?? '').trim()
    if (v === 'none' || v === 'transparent') return whole
    return `${attr}="${colour}"`
  })
}

export interface PoseOptions {
  layer?: Layer
  /** Flip the whole drawing left to right (the right slot's view). */
  mirror?: boolean
  /** Hide every <g data-style="..."> whose style is listed: the drawing's optional layers. */
  hide?: string[]
}

/** The posed SVG text for one frame. */
export function poseSvg(doc: PuppetDoc, pose: Pose, opts: PoseOptions = {}): string {
  const layer = opts.layer ?? 'beauty'
  const out: string[] = []
  let cursor = 0
  const push = (s: string) => out.push(s)
  const emitText = (upto: number) => {
    if (upto > cursor) push(doc.text.slice(cursor, upto))
    cursor = upto
  }
  let bodyDone = false
  let depth = 0
  for (const t of doc.tags) {
    emitText(t.start)
    let raw = doc.text.slice(t.start, t.end)
    if (t.name === 'svg' && t.kind === 'open' && !bodyDone) {
      bodyDone = true
      push(raw)
      cursor = t.end
      if (layer === 'mask')
        push(
          `<rect x="0" y="0" width="${num(doc.width)}" height="${num(doc.height)}" fill="black"/>`,
        )
      if (opts.mirror) push(`<g transform="translate(${num(doc.width)} 0) scale(-1 1)">`)
      continue
    }
    if (t.name === 'svg' && t.kind === 'close' && opts.mirror && depth === 0) {
      push('</g>')
    }
    if (t.name === 'g' && t.kind !== 'close') {
      const inject: string[] = []
      if (t.part) {
        const part = doc.parts.get(t.part)!
        const p = pose.parts.get(t.part) ?? HOME
        inject.push(`transform="${partTransform(part.pivot, p)}"`)
        if (layer === 'mask' && part.tint) inject.push('fill="white"')
      }
      if (t.shape) {
        const part = doc.parts.get(t.shape.part)!
        const shown = pose.shapes.get(t.shape.part) ?? part.shapes[0]
        if (shown !== t.shape.name || pose.drawn?.has(t.shape.part)) inject.push('display="none"')
      }
      const style = t.attrs.get('data-style')
      if (style && opts.hide?.includes(style) && !inject.includes('display="none"')) {
        inject.push('display="none"')
      }
      if (inject.length > 0) {
        raw = raw.replace(/\s*\/?>$/, (end) => ` ${inject.join(' ')}${end.trim()}`)
      }
    }
    if (layer === 'mask' && t.kind !== 'close' && t.name !== 'svg') {
      raw = recolour(raw, (t.tint ?? tintAt(doc, t)) ? 'white' : 'black')
    }
    if (t.name === 'g' && t.kind === 'open') depth++
    if (t.name === 'g' && t.kind === 'close') depth--
    push(raw)
    cursor = t.end
    const drawn = t.part && t.kind === 'open' ? pose.drawn?.get(t.part) : undefined
    if (drawn) {
      const part = doc.parts.get(t.part!)!
      const svg = drawn.svg + (opts.hide?.includes('shade') ? '' : drawn.shade)
      push(layer === 'mask' ? recolour(svg, part.tint ? 'white' : 'black') : svg)
    }
  }
  emitText(doc.text.length)
  return out.join('')
}

// Non-<g> tags carry no tint flag of their own: it is the state of the nearest enclosing <g>.
function tintAt(doc: PuppetDoc, t: Tag): boolean {
  let depth = 0
  for (let i = doc.tags.indexOf(t) - 1; i >= 0; i--) {
    const u = doc.tags[i]!
    if (u.name !== 'g') continue
    if (u.kind === 'close') depth++
    else if (u.kind === 'open') {
      if (depth === 0) return u.tint ?? false
      depth--
    }
  }
  return false
}

// ---- world transforms, for the springs

export type Matrix = [number, number, number, number, number, number]

const I: Matrix = [1, 0, 0, 1, 0, 0]

function mul(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ]
}

function translate(x: number, y: number): Matrix {
  return [1, 0, 0, 1, x, y]
}

export function partMatrix(pivot: Pivot, p: PartPose): Matrix {
  const r = (p.rotate * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  const rot: Matrix = [c, s, -s, c, 0, 0]
  const sc: Matrix = [p.scaleX, 0, 0, p.scaleY, 0, 0]
  return mul(
    mul(mul(mul(translate(p.x, p.y), translate(pivot.x, pivot.y)), rot), sc),
    translate(-pivot.x, -pivot.y),
  )
}

/** Where a point drawn in a part's own coordinates lands in the frame under a pose. */
export function worldPoint(doc: PuppetDoc, pose: Pose, name: string, point: Pivot): Pivot {
  const chain: Part[] = []
  for (
    let p: Part | undefined = doc.parts.get(name);
    p;
    p = p.parent ? doc.parts.get(p.parent) : undefined
  ) {
    chain.unshift(p)
  }
  let m = I
  for (const p of chain) m = mul(m, partMatrix(p.pivot, pose.parts.get(p.name) ?? HOME))
  return { x: m[0] * point.x + m[2] * point.y + m[4], y: m[1] * point.x + m[3] * point.y + m[5] }
}

/** Where a part's pivot lands in the frame under a pose. */
export function worldPivot(doc: PuppetDoc, pose: Pose, name: string): Pivot {
  return worldPoint(doc, pose, name, doc.parts.get(name)!.pivot)
}
