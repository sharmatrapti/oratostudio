import {
  buildSpriteTimeline,
  onePassDuration,
  pickCharacterFile,
  type CharacterFile,
  type CharacterInfoT,
  type SpriteTimeline,
  type ActionSpec,
  type WalkReach,
} from './character.js'
import { resolveColor, type Palette } from './colors.js'
import { fitText } from './layout/fit.js'
import { mockMeasure, type MeasureFn } from './measure.js'
import { nearest } from './nearest.js'
import type { SpeechRange } from './speech.js'
import type { AssetT, AudioElementT, DrawnElementT, ElementT, Scene } from './scene.js'
import {
  FRAME_SIZES,
  SAFE_PCT,
  slotTableFor,
  slotToPx,
  type PxBox,
  type SlotTable,
} from './slots.js'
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
  /** Lines that fit the frame (and maxLines) at the size used; `lines` > this when overflowing. */
  linesAllowed: number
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
  /** Text background colour resolved. */
  textBackground?: string
  /**
   * Text background drawn as one panel (WP 2.13): `box` is the panel, the glyphs sit `padding`
   * inside it, both in frame pixels after `scale`. Absent when neither is given: the colour is
   * then painted line by line behind the words, like a highlighter.
   */
  textPanel?: { padding: number; radius: number }
  /** Character: what is really drawn inside `box` over its actions; absent when not known. */
  drawn?: PxBox
  asset?: string
  /** Character: the action list as video seeks over the element's span (9.1). */
  sprite?: SpriteTimeline
  /** Character: tint colour resolved; only when the asset has a tint mask. */
  tint?: string
  /**
   * Character: drawn flipped horizontally (9.1). A character facing `right` is mirrored in
   * `character-right`, one facing `left` in `character-left`; the element's `mirror` flips that.
   */
  mirror?: boolean
  /** Character: the video file to decode, the smallest size at least the drawn width (WP 2.5). */
  characterFile?: CharacterFile
  /** Children laid out under this element by `stack`. */
  stackChildren?: string[]
  source: DrawnElementT
}

/** The `info.json` fields an asset carries, as a CharacterInfo, or null for a non-character. */
function characterInfo(a: AssetT | undefined): CharacterInfoT | null {
  if (!a || a.kind !== 'character2d' || !a.meta.actions || !a.meta.fps) return null
  const info: CharacterInfoT = {
    name: a.id,
    fps: a.meta.fps,
    size: { width: a.meta.width ?? 0, height: a.meta.height ?? 0 },
    actions: a.meta.actions,
  }
  if (a.meta.facing) info.facing = a.meta.facing
  if (a.meta.groundY !== undefined) info.groundY = a.meta.groundY
  if (a.meta.seatY !== undefined) info.seatY = a.meta.seatY
  if (a.meta.tint) info.tint = a.meta.tint
  return info
}

/** The part of a character's box its body covers over the named actions, or null when unknown. */
function drawnBounds(
  info: CharacterInfoT,
  played: string[],
  box: PxBox,
  mirror: boolean,
): PxBox | null {
  const all = played.map((n) => info.actions[n]?.bounds)
  if (all.length === 0 || all.some((b) => !b)) return null
  const x0 = Math.min(...all.map((b) => b!.x))
  const y0 = Math.min(...all.map((b) => b!.y))
  const x1 = Math.max(...all.map((b) => b!.x + b!.width))
  const y1 = Math.max(...all.map((b) => b!.y + b!.height))
  const { width: W, height: H } = info.size
  const left = mirror ? W - x1 : x0
  return {
    x: box.x + (left / W) * box.w,
    y: box.y + (y0 / H) * box.h,
    w: ((x1 - x0) / W) * box.w,
    h: ((y1 - y0) / H) * box.h,
  }
}

/** How far a walking character's place is from outside the frame on each side, in source pixels. */
function walkReach(
  info: CharacterInfoT,
  actions: readonly ActionSpec[],
  box: PxBox,
  frameW: number,
): WalkReach | null {
  const walk = actions.map((a) => info.actions[a.name]).find((a) => a?.travel)
  if (!walk || box.w <= 0) return null
  const k = info.size.width / box.w
  const b = walk.bounds ?? { x: 0, width: info.size.width }
  // Whichever way she faces, the wider side of her drawing has to be out as well.
  const half = Math.max(info.size.width / 2 - b.x, b.x + b.width - info.size.width / 2)
  const middle = (box.x + box.w / 2) * k
  return { left: middle + half, right: frameW * k - middle + half }
}

export interface ResolvedAudio {
  id: string
  /** The scene of a scene-level audio element; null for project-level `audio[]` (3.1). */
  sceneId: string | null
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
    // A character's natural length is one pass of each action (9.1), not the video's.
    if (el.type === 'character2d') {
      const info = characterInfo(a)
      return info ? onePassDuration(info, el.actions) : null
    }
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
    const fontSize =
      typeof el.size === 'number'
        ? el.size * scaleH
        : role.base * scaleH * (el.size ? SIZE_STEPS[el.size] : 1)
    const fit = fitText(
      {
        text: el.text,
        font,
        weight,
        lineHeight,
        fontSize,
        minFontSize: role.min * scaleH,
        maxWidth,
        maxHeight,
        ...(el.maxLines !== undefined ? { maxLines: el.maxLines } : {}),
      },
      measure,
    )
    return {
      font,
      fontSize: r3(fit.fontSize),
      weight,
      lineHeight,
      lines: fit.lines,
      overflow: fit.overflow,
      linesAllowed: fit.linesAllowed,
      w: Math.min(fit.width, maxWidth),
      h: fit.height,
    }
  }

  const contentFor = (
    el: DrawnElementT,
    frame: PxBox,
  ): { w: number; h: number; fit?: 'cover' | 'contain'; text?: TextLayout } => {
    switch (el.type) {
      case 'text': {
        const pad = (el.background?.padding ?? 0) * scaleH
        const t = layoutText(el, Math.max(1, frame.w - 2 * pad), Math.max(1, frame.h - 2 * pad))
        return { w: t.w + 2 * pad, h: t.h + 2 * pad, text: t }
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

  /**
   * A stack is anchored as one block (5.1): once its last child is placed, the parent and its
   * children move together so the block, not the parent alone, sits at the parent's vertical
   * anchor in its frame. A parent aligned vertically with alignTo keeps its own y.
   */
  const anchorStack = (parent: ResolvedElement) => {
    const side = parent.source.placement.alignTo?.side
    if (side === 'top' || side === 'bottom' || side === 'middle') return
    const members = [parent, ...(parent.stackChildren ?? []).map((id) => placed.get(id)!)]
    const last = members.at(-1)!
    const blockH = last.box.y + last.box.h - parent.box.y
    const [v] = parent.anchor === 'center' ? ['center'] : parent.anchor.split('-')
    const factor = v === 'top' ? 0 : v === 'bottom' ? 1 : 0.5
    const dy = factor * (parent.box.h - blockH)
    if (dy === 0) return
    for (const m of members) m.box = roundBox({ ...m.box, y: m.box.y + dy })
  }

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
    if (el.type === 'character2d' && anchor.startsWith('bottom')) {
      // Bottom anchoring lands the ground line, not the source's bottom edge, on the frame
      // bottom (9.1); the transparent rows under the feet hang below it.
      const info = characterInfo(assets.get(el.asset))
      if (info?.groundY !== undefined && info.size.height > 0) {
        box.y += box.h * (1 - info.groundY / info.size.height)
      }
    }
    if (p.alignTo) {
      const t = p.alignTo
      let target: PxBox
      if (t.to === 'frame') {
        const mx = (W * SAFE_PCT) / 100
        const my = (H * SAFE_PCT) / 100
        target = { x: mx, y: my, w: W - 2 * mx, h: H - 2 * my }
      } else {
        const other = placed.get(t.to)
        if (!other) throw new ResolveError(`"${el.id}" aligns to "${t.to}", which is not placed`)
        target = other.box
      }
      if (t.side === 'left') box.x = target.x
      else if (t.side === 'right') box.x = target.x + target.w - box.w
      else if (t.side === 'center') box.x = target.x + (target.w - box.w) / 2
      else if (t.side === 'top') box.y = target.y
      else if (t.side === 'bottom') box.y = target.y + target.h - box.h
      else box.y = target.y + (target.h - box.h) / 2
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
      if (el.background) {
        out.textBackground = color(el.background.color)
        const { padding, radius } = el.background
        const k = scaleH * (p.scale ?? 1)
        if (padding > 0 || radius > 0) {
          out.textPanel = { padding: r3(padding * k), radius: r3(radius * k) }
        }
      }
    }
    if (el.type === 'shape') {
      out.fill = color(el.fill)
      if (el.stroke) out.stroke = { color: color(el.stroke.color), width: el.stroke.width }
    }
    if ('asset' in el) out.asset = el.asset
    if (el.type === 'character2d') {
      const a = assets.get(el.asset)
      const info = characterInfo(a)
      if (info) {
        const speech = el.lipsync ? speechFor(el.lipsync, start, end) : undefined
        const reach = walkReach(info, el.actions, out.box, W)
        out.sprite = buildSpriteTimeline(info, el.actions, end - start, {
          ...(speech ? { speech } : {}),
          ...(reach ? { reach } : {}),
        })
        if (info.tint) out.tint = color(el.tint ?? 'brand')
      }
      // A character made for one side is mirrored in the other slot; `mirror` flips that.
      const facesAway =
        (info?.facing === 'right' && p.slot === 'character-right') ||
        (info?.facing === 'left' && p.slot === 'character-left')
      out.mirror = facesAway !== (el.mirror ?? false)
      if (info && out.sprite) {
        // Her place is where she stands: a walk passes through the frame on its way.
        const all = [...new Set(out.sprite.actions.map((x) => x.name))]
        const standing = all.filter((n) => !info.actions[n]!.travel)
        const played = standing.length > 0 ? standing : all
        const drawn = drawnBounds(info, played, out.box, out.mirror)
        if (drawn) out.drawn = roundBox(drawn)
      }
      if (a) out.characterFile = pickCharacterFile(a, out.box.w)
    }
    if (p.stack) out.stackChildren = [...p.stack.with]
    return out
  }

  /** When the voice of audio element `id` is heard inside [start, end), from `start`. */
  function speechFor(id: string, start: number, end: number): SpeechRange[] {
    const a = items.get(id)?.el
    if (a?.type !== 'audio') {
      throw new ResolveError(
        `lipsync: "${id}" is not an audio element. Name the voice's element.`,
        [id],
      )
    }
    const speed = a.speed ?? 1
    const from = a.trim?.start ?? 0
    const base = elStart(id)
    const stop = Math.min(end, elEnd(id))
    return (assets.get(a.asset)?.meta.speech ?? []).flatMap(([s, e]): SpeechRange[] => {
      const lo = Math.max(start, base, base + (s - from) / speed)
      const hi = Math.min(stop, base + (Math.min(e, a.trim?.end ?? Infinity) - from) / speed)
      return hi > lo ? [[r3(lo - start), r3(hi - start)]] : []
    })
  }

  // ---- assemble
  const scenes: ResolvedSceneSection[] = scene.scenes.map((sec, i) => {
    const start = sceneStart(i)
    const end = sceneEnd(i)
    const drawn = sec.elements.filter(
      (e): e is DrawnElementT => e.type !== 'audio' && e.type !== 'captions',
    )
    const ordered = placementOrder(drawn, stackParent, sec.id, allIds)
    for (const el of ordered) {
      const res = place(el, sec.id, elStart(el.id), elEnd(el.id))
      res.localStart = r3(res.start - start)
      placed.set(el.id, res)
      const parentId = stackParent.get(el.id)
      const parent = parentId ? placed.get(parentId) : undefined
      if (parent && parent.stackChildren?.at(-1) === el.id) anchorStack(parent)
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

  // Project-level tracks, then scene-level audio elements (spec 3.1: two homes, one mix).
  const sceneAudio = scene.scenes.flatMap((sec) =>
    sec.elements
      .filter((e): e is AudioElementT => e.type === 'audio')
      .map((a) => ({ a, sceneId: sec.id as string | null })),
  )
  const audio: ResolvedAudio[] = [
    ...scene.audio.map((a) => ({ a, sceneId: null as string | null })),
    ...sceneAudio,
  ].map(({ a, sceneId }) => ({
    id: a.id,
    sceneId,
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

/**
 * Placement order inside one scene: an element after its stack parent and after the element
 * it aligns to. A cycle, a reference to an unknown id, or to an element of another scene is
 * an error naming the ids (spec 3.1, FR-13).
 */
function placementOrder(
  drawn: DrawnElementT[],
  stackParent: Map<string, string>,
  sceneId: string,
  allIds: string[],
): DrawnElementT[] {
  const byId = new Map(drawn.map((e) => [e.id, e]))
  const deps = (e: DrawnElementT): string[] => {
    const out: string[] = []
    // A stack child follows its parent and the sibling above it.
    const parent = stackParent.get(e.id)
    if (parent) {
      out.push(parent)
      const siblings = byId.get(parent)?.placement.stack?.with ?? []
      const prev = siblings[siblings.indexOf(e.id) - 1]
      if (prev) out.push(prev)
    }
    // Aligning to any member of a stack waits for the whole stack (it moves as a block).
    const stackOf = (id: string): string[] => {
      const root = stackParent.get(id) ?? id
      return [root, ...(byId.get(root)?.placement.stack?.with ?? [])]
    }
    const to = e.placement.alignTo?.to
    if (to && to !== 'frame') {
      if (!byId.has(to)) {
        const known = allIds.includes(to)
        const hint = known ? null : nearest(to, [...byId.keys(), 'frame'], {})
        throw new ResolveError(
          known
            ? `"${e.id}" aligns to "${to}", which is in another scene; align to an element of scene "${sceneId}" or to "frame"`
            : `"${e.id}" aligns to unknown id "${to}"${hint ? `; did you mean "${hint.value}"?` : ''}`,
          [e.id, to],
        )
      }
      out.push(...stackOf(to))
    }
    return out.filter((d) => byId.has(d) && d !== e.id)
  }
  const done = new Set<string>()
  const visiting: string[] = []
  const out: DrawnElementT[] = []
  const visit = (e: DrawnElementT) => {
    if (done.has(e.id)) return
    const at = visiting.indexOf(e.id)
    if (at >= 0) {
      const ids = visiting.slice(at)
      throw new ResolveError(
        `placement cycle between ${ids.map((i) => `"${i}"`).join(' and ')} (stack or alignTo)`,
        ids,
      )
    }
    visiting.push(e.id)
    for (const d of deps(e)) visit(byId.get(d)!)
    visiting.pop()
    done.add(e.id)
    out.push(e)
  }
  for (const e of drawn) visit(e)
  return out
}
