import { resolveColor, type Palette } from './colors.js'
import { mockMeasure, type MeasureFn } from './measure.js'
import { nearest } from './nearest.js'
import type { AssetT, AudioElementT, DrawnElementT, ElementT, Scene } from './scene.js'
import { FRAME_SIZES, slotTableFor, slotToPx, type PxBox, type SlotTable } from './slots.js'
import { describeTiming, parseTiming, type TimingRef } from './timing.js'
import { SIZE_STEPS, TYPE_SCALE, type Anchor, type Aspect, type SlotName } from './vocabulary.js'

// resolveScene(): words, slots and relative timings in, pixels and global seconds out (spec 3.1).
// Pure and deterministic; used by the server (layout_report) and the renderer page alike.

export interface ResolveOptions {
  /** Text measurement; the page's measureText in production, mockMeasure by default. */
  measure?: MeasureFn
  /** Font family used when an element names none. */
  defaultFont?: string
}

export interface TextLayout {
  font: string
  fontSize: number
  weight: number
  lineHeight: number
  lines: number
  /** true when even the role's minimum size does not fit the slot (spec 5.1: never clip silently). */
  overflow: boolean
}

export interface ResolvedElement {
  id: string
  type: ElementT['type']
  sceneId: string
  /** Global seconds. */
  start: number
  end: number
  /** Element-local view: seconds after the scene start. */
  localStart: number
  slot: SlotName | null
  anchor: Anchor
  /** Pixel box of the drawn content. */
  box: PxBox
  /** The slot or coordinate box the content was placed in. */
  frame: PxBox
  fit?: 'cover' | 'contain'
  text?: TextLayout
  color?: string
  fill?: string
  /** Shape stroke with its colour resolved. */
  stroke?: { color: string; width: number }
  /** Text background colour resolved (padding and radius stay on `source`). */
  textBackground?: string
  asset?: string
  /** Children laid out under this element by `stack`. */
  stackChildren?: string[]
  source: DrawnElementT
}

export interface ResolvedAudio {
  id: string
  start: number
  end: number
  asset: string
  volume: number
  source: AudioElementT
}

export interface ResolvedSceneSection {
  id: string
  index: number
  start: number
  end: number
  duration: number
  background: string | null
  transitionIn: { name: string; duration: number } | null
  elements: ResolvedElement[]
}

export interface ResolvedScene {
  settings: {
    width: number
    height: number
    aspect: Aspect
    fps: number
    background: string
    transparent: boolean
    palette: Palette
  }
  /** Total length in seconds (end of the last scene). */
  duration: number
  /** The scene's assets as written (src relative to the project folder or `assets://`). */
  assets: AssetT[]
  scenes: ResolvedSceneSection[]
  audio: ResolvedAudio[]
  /** Slot table in use, in pixels, for overlays and the linter. */
  slots: Record<SlotName, PxBox & { anchor: Anchor }>
}

export class ResolveError extends Error {
  constructor(
    message: string,
    public readonly ids: string[] = [],
  ) {
    super(message)
    this.name = 'ResolveError'
  }
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

function pctOrPx(v: number | string, total: number): number {
  if (typeof v === 'number') return v
  return (parseFloat(v) / 100) * total
}

/** Position a content box of size (w, h) inside a frame by anchor. */
function anchorIn(frame: PxBox, w: number, h: number, anchor: Anchor): PxBox {
  const [v, hz] = anchor === 'center' ? ['center', 'center'] : anchor.split('-')
  const x =
    hz === 'left' ? frame.x : hz === 'right' ? frame.x + frame.w - w : frame.x + (frame.w - w) / 2
  const y =
    v === 'top' ? frame.y : v === 'bottom' ? frame.y + frame.h - h : frame.y + (frame.h - h) / 2
  return { x, y, w, h }
}

function fitInto(
  frame: PxBox,
  natW: number,
  natH: number,
  fit: 'cover' | 'contain',
): { w: number; h: number } {
  if (natW <= 0 || natH <= 0) return { w: frame.w, h: frame.h }
  const s =
    fit === 'cover'
      ? Math.max(frame.w / natW, frame.h / natH)
      : Math.min(frame.w / natW, frame.h / natH)
  return fit === 'cover' ? { w: frame.w, h: frame.h } : { w: natW * s, h: natH * s }
}

function roundBox(b: PxBox): PxBox {
  return { x: r3(b.x), y: r3(b.y), w: r3(b.w), h: r3(b.h) }
}

export function resolveScene(scene: Scene, opts: ResolveOptions = {}): ResolvedScene {
  const measure = opts.measure ?? mockMeasure
  const defaultFont = opts.defaultFont ?? 'Inter'

  // ---- settings
  const s = scene.settings
  const size =
    s.aspect === 'custom'
      ? { width: s.width!, height: s.height! }
      : {
          width: s.width ?? FRAME_SIZES[s.aspect].width,
          height: s.height ?? FRAME_SIZES[s.aspect].height,
        }
  const W = size.width
  const H = size.height
  const palette: Palette = {
    brand: resolveColor(s.palette.brand, s.palette as Palette),
    accent: resolveColor(s.palette.accent, s.palette as Palette),
    fg: resolveColor(s.palette.fg, s.palette as Palette),
    bg: resolveColor(s.palette.bg, s.palette as Palette),
    muted: resolveColor(s.palette.muted, s.palette as Palette),
  }
  const color = (v: string) => resolveColor(v, palette)
  const table: SlotTable = slotTableFor(s.aspect, W, H)

  // ---- index
  const assets = new Map(scene.assets.map((a) => [a.id, a]))
  type Item =
    { kind: 'element'; el: ElementT; sceneIndex: number } | { kind: 'audio'; el: AudioElementT }
  const items = new Map<string, Item>()
  scene.scenes.forEach((sec, i) =>
    sec.elements.forEach((el) => items.set(el.id, { kind: 'element', el, sceneIndex: i })),
  )
  scene.audio.forEach((a) => items.set(a.id, { kind: 'audio', el: a }))
  const allIds = [...items.keys()]

  // ---- timing: lazy evaluation with cycle detection
  const startMemo = new Map<string, number>()
  const endMemo = new Map<string, number>()
  const sceneStartMemo = new Map<number, number>()
  const sceneEndMemo = new Map<number, number>()
  const visiting = new Set<string>()

  const guard = <T>(key: string, memo: Map<string, T>, fn: () => T): T => {
    const hit = memo.get(key)
    if (hit !== undefined) return hit
    if (visiting.has(key)) {
      const ids = [
        ...new Set(
          [...visiting]
            .filter((k) => k.startsWith('el:'))
            .map((k) => k.slice(3).replace(/:end$/, '')),
        ),
      ]
      throw new ResolveError(`timing cycle between ${ids.map((i) => `"${i}"`).join(' and ')}`, ids)
    }
    visiting.add(key)
    try {
      const v = fn()
      memo.set(key, v)
      return v
    } finally {
      visiting.delete(key)
    }
  }

  const refTarget = (from: string, ref: TimingRef & { id: string }): Item => {
    const it = items.get(ref.id)
    if (!it) {
      const hint = nearest(ref.id, allIds, {})
      throw new ResolveError(
        `${describeTiming(from, ref)}: unknown id "${ref.id}"${hint ? `; did you mean "${hint.value}"?` : ''}`,
        [from, ref.id],
      )
    }
    return it
  }

  const assetDuration = (el: ElementT | AudioElementT): number | null => {
    if (!('asset' in el)) return null
    const a = assets.get(el.asset)
    if (!a?.meta.duration) return null
    let d = a.meta.duration
    if ('trim' in el && el.trim) d = Math.max(0, Math.min(el.trim.end, d) - el.trim.start)
    if ('speed' in el && el.speed) d = d / el.speed
    return d
  }

  const sceneStart = (i: number): number =>
    guard(`scene:${i}:start`, sceneStartMemo as unknown as Map<string, number>, () => {
      if (i === 0) return 0
      const overlap = scene.scenes[i]!.transitionIn?.duration ?? 0
      return sceneEnd(i - 1) - overlap
    })

  const sceneEnd = (i: number): number =>
    guard(`scene:${i}:end`, sceneEndMemo as unknown as Map<string, number>, () => {
      const sec = scene.scenes[i]!
      const base = sceneStart(i)
      if (typeof sec.duration === 'number') return base + sec.duration
      // 'auto': the last end among elements whose duration is explicit (not 'until end').
      let last = -Infinity
      for (const el of sec.elements) {
        const d = el.timeline.duration
        const ref = d === undefined ? null : parseTiming(d, true)
        if (ref?.kind === 'untilEnd') continue
        if (d === undefined && assetDuration(el) === null) continue
        last = Math.max(last, elEnd(el.id))
      }
      if (!Number.isFinite(last)) {
        throw new ResolveError(
          `scene "${sec.id}" has duration "auto" but no element with a definite duration; give the scene a duration in seconds or one element a duration`,
          [sec.id],
        )
      }
      return last
    })

  const elStart = (id: string): number =>
    guard(`el:${id}`, startMemo, () => {
      const it = items.get(id)!
      const base = it.kind === 'audio' ? 0 : sceneStart(it.sceneIndex)
      const ref = parseTiming(it.el.timeline.start)!
      switch (ref.kind) {
        case 'absolute':
          return base + ref.seconds
        case 'after':
          refTarget(id, ref)
          return elEnd(ref.id) + ref.offset
        case 'with':
          refTarget(id, ref)
          return elStart(ref.id) + ref.offset
        case 'match':
          refTarget(id, ref)
          return elStart(ref.id)
        default:
          return base
      }
    })

  const elEnd = (id: string): number =>
    guard(`el:${id}:end`, endMemo, () => {
      const it = items.get(id)!
      const start = elStart(id)
      const d = it.el.timeline.duration
      const untilEnd = () => (it.kind === 'audio' ? totalEnd() : sceneEnd(it.sceneIndex))
      if (d === undefined) {
        const ad = assetDuration(it.el)
        return ad !== null ? start + ad : untilEnd()
      }
      const ref = parseTiming(d, true)!
      switch (ref.kind) {
        case 'absolute':
          return start + ref.seconds
        case 'untilEnd':
          return untilEnd()
        case 'match':
          refTarget(id, ref)
          return elEnd(ref.id)
        case 'after':
        case 'with':
          refTarget(id, ref)
          return elEnd(ref.id) + ref.offset
      }
    })

  const totalEnd = (): number => sceneEnd(scene.scenes.length - 1)

  // ---- placement
  const slotsPx = Object.fromEntries(
    Object.entries(table.slots).map(([name, sl]) => [
      name,
      { ...roundBox(slotToPx(sl, W, H)), anchor: sl.anchor },
    ]),
  ) as ResolvedScene['slots']

  const stackParent = new Map<string, string>()
  for (const sec of scene.scenes) {
    for (const el of sec.elements) {
      if (el.type !== 'audio' && el.type !== 'captions' && el.placement.stack) {
        for (const child of el.placement.stack.with) stackParent.set(child, el.id)
      }
    }
  }

  const scaleH = H / 1080

  const layoutText = (
    el: Extract<DrawnElementT, { type: 'text' }>,
    maxWidth: number,
    maxHeight: number,
  ): TextLayout & { w: number; h: number } => {
    const role = TYPE_SCALE[el.role]
    const weight = el.weight ?? role.weight
    const lineHeight = el.lineHeight ?? 1.2
    const font = el.font ?? defaultFont
    let fontSize =
      typeof el.size === 'number'
        ? el.size * scaleH
        : role.base * scaleH * (el.size ? SIZE_STEPS[el.size] : 1)
    const min = Math.min(fontSize, role.min * scaleH)
    let m = measure({ text: el.text, font, fontSize, weight, maxWidth, lineHeight })
    const fits = () =>
      m.height <= maxHeight &&
      (el.maxLines === undefined || m.lines <= el.maxLines) &&
      m.width <= maxWidth
    while (!fits() && fontSize > min) {
      fontSize = Math.max(min, fontSize * 0.92)
      m = measure({ text: el.text, font, fontSize, weight, maxWidth, lineHeight })
    }
    return {
      font,
      fontSize: r3(fontSize),
      weight,
      lineHeight,
      lines: m.lines,
      overflow: !fits(),
      w: Math.min(m.width, maxWidth),
      h: m.height,
    }
  }

  const contentFor = (
    el: DrawnElementT,
    frame: PxBox,
  ): { w: number; h: number; fit?: 'cover' | 'contain'; text?: TextLayout } => {
    switch (el.type) {
      case 'text': {
        const t = layoutText(el, frame.w, frame.h)
        return { w: t.w, h: t.h, text: t }
      }
      case 'image':
      case 'video': {
        const a = assets.get(el.asset)
        const fit =
          el.fit ?? el.placement.fit ?? (el.placement.slot === 'full-bleed' ? 'cover' : 'contain')
        const { w, h } = fitInto(frame, a?.meta.width ?? 0, a?.meta.height ?? 0, fit)
        return { w, h, fit }
      }
      case 'character2d': {
        const a = assets.get(el.asset)
        const { w, h } = fitInto(frame, a?.meta.width ?? 0, a?.meta.height ?? 0, 'contain')
        return { w, h, fit: 'contain' }
      }
      case 'shape':
      default:
        return { w: frame.w, h: frame.h }
    }
  }

  const placed = new Map<string, ResolvedElement>()

  const place = (
    el: DrawnElementT,
    sceneId: string,
    start: number,
    end: number,
  ): ResolvedElement => {
    const p = el.placement
    let frame: PxBox
    let anchor: Anchor
    if (p.slot) {
      const sl = table.slots[p.slot]
      frame = slotToPx(sl, W, H)
      anchor = p.anchor ?? sl.anchor
    } else {
      const x = pctOrPx(p.x!, W)
      const y = pctOrPx(p.y!, H)
      const w = p.width !== undefined ? pctOrPx(p.width, W) : W - x
      const h = p.height !== undefined ? pctOrPx(p.height, H) : H - y
      frame = { x, y, w, h }
      anchor = p.anchor ?? 'top-left'
    }
    if (p.align) {
      const [v] = anchor === 'center' ? ['center'] : anchor.split('-')
      anchor = (v === 'center' && p.align === 'center' ? 'center' : `${v}-${p.align}`) as Anchor
    }
    const content = contentFor(el, frame)
    let w = p.width !== undefined && el.type !== 'text' ? pctOrPx(p.width, W) : content.w
    let h = p.height !== undefined && el.type !== 'text' ? pctOrPx(p.height, H) : content.h
    let box = anchorIn(frame, w, h, anchor)
    if (p.scale !== undefined && p.scale !== 1) {
      w = box.w * p.scale
      h = box.h * p.scale
      box = anchorIn(frame, w, h, anchor)
    }
    if (p.nudge) {
      box.x += p.nudge.x ? pctOrPx(p.nudge.x, W) : 0
      box.y += p.nudge.y ? pctOrPx(p.nudge.y, H) : 0
    }
    const parentId = stackParent.get(el.id)
    if (parentId) {
      const parent = placed.get(parentId)
      if (parent) {
        const gapPct = parent.source.placement.stack?.gap ?? '2%'
        const siblings = parent.source.placement.stack!.with
        const prevId = siblings[siblings.indexOf(el.id) - 1] ?? parentId
        const prev = placed.get(prevId) ?? parent
        box.y = prev.box.y + prev.box.h + pctOrPx(gapPct, H)
        const [, hz] = parent.anchor === 'center' ? ['center', 'center'] : parent.anchor.split('-')
        box.x =
          hz === 'left'
            ? parent.box.x
            : hz === 'right'
              ? parent.box.x + parent.box.w - box.w
              : parent.box.x + (parent.box.w - box.w) / 2
      }
    }
    const out: ResolvedElement = {
      id: el.id,
      type: el.type,
      sceneId,
      start: r3(start),
      end: r3(end),
      localStart: 0,
      slot: p.slot ?? null,
      anchor,
      box: roundBox(box),
      frame: roundBox(frame),
      source: el,
    }
    if (content.fit) out.fit = content.fit
    if (content.text) out.text = content.text
    if (el.type === 'text') {
      out.color = color(el.color ?? 'fg')
      if (el.background) out.textBackground = color(el.background.color)
    }
    if (el.type === 'shape') {
      out.fill = color(el.fill)
      if (el.stroke) out.stroke = { color: color(el.stroke.color), width: el.stroke.width }
    }
    if ('asset' in el) out.asset = el.asset
    if (p.stack) out.stackChildren = [...p.stack.with]
    return out
  }

  // ---- assemble
  const scenes: ResolvedSceneSection[] = scene.scenes.map((sec, i) => {
    const start = sceneStart(i)
    const end = sceneEnd(i)
    const drawn = sec.elements.filter(
      (e): e is DrawnElementT => e.type !== 'audio' && e.type !== 'captions',
    )
    // Parents before their stack children.
    const ordered = [...drawn].sort(
      (a, b) => (stackParent.has(a.id) ? 1 : 0) - (stackParent.has(b.id) ? 1 : 0),
    )
    for (const el of ordered) {
      const res = place(el, sec.id, elStart(el.id), elEnd(el.id))
      res.localStart = r3(res.start - start)
      placed.set(el.id, res)
    }
    return {
      id: sec.id,
      index: i,
      start: r3(start),
      end: r3(end),
      duration: r3(end - start),
      background: sec.background ? color(sec.background) : null,
      transitionIn: sec.transitionIn ?? null,
      elements: drawn.map((e) => placed.get(e.id)!),
    }
  })

  const audio: ResolvedAudio[] = scene.audio.map((a) => ({
    id: a.id,
    start: r3(elStart(a.id)),
    end: r3(elEnd(a.id)),
    asset: a.asset,
    volume: a.volume ?? 1,
    source: a,
  }))

  return {
    settings: {
      width: W,
      height: H,
      aspect: s.aspect,
      fps: s.fps,
      background: color(s.background),
      transparent: s.transparent,
      palette,
    },
    duration: r3(totalEnd()),
    assets: scene.assets,
    scenes,
    audio,
    slots: slotsPx,
  }
}
