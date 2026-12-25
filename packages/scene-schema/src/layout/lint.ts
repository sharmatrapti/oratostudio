// Layout linter (spec 07, section 5.3; FR-15). Runs on a resolved scene, no render needed:
// the boxes are the resolver's, whose text was measured by the page (or the table mock).
import type { ResolvedElement, ResolvedScene, ResolvedSceneSection } from '../resolve.js'
import { SAFE_PCT, TITLE_SAFE_PCT, type PxBox } from '../slots.js'

export type Side = 'left' | 'right' | 'top' | 'bottom'

export type LayoutIssue =
  | { kind: 'overlap'; a: string; b: string; areaPct: number }
  | { kind: 'textOverflow'; id: string; lines: number; needed: number }
  | { kind: 'outsideSafe'; id: string; side: Side }
  | { kind: 'outsideTitleSafe'; id: string; side: Side }
  | { kind: 'lowContrast'; id: string; ratio: number }

export interface LayoutReport {
  t: number
  sceneId: string | null
  elements: { id: string; type: string; box: PxBox; slot?: string; visible: boolean }[]
  issues: LayoutIssue[]
  summary: string
}

/** Overlaps smaller than this share of the smaller box are rounding, not layout. */
const MIN_OVERLAP_PCT = 0.5
/** Boxes may poke this many px past a safe line (antialiasing, rounding). */
const EDGE_TOLERANCE_PX = 1

const r1 = (n: number) => Math.round(n * 10) / 10

function area(b: PxBox): number {
  return Math.max(0, b.w) * Math.max(0, b.h)
}

function intersection(a: PxBox, b: PxBox): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

/** The section on screen at t: the last one that has started (as the page draws it). */
export function sectionAt(scene: ResolvedScene, t: number): ResolvedSceneSection | null {
  let active: ResolvedSceneSection | null = scene.scenes[0] ?? null
  for (const sec of scene.scenes) if (sec.start <= t) active = sec
  return active
}

/** What an element covers on screen: a character's body where known, not its empty frame. */
const covered = (e: ResolvedElement): PxBox => e.drawn ?? e.box

/** Slots in this section that hold a character: a picture put in one is that character's prop. */
function characterSlots(sec: ResolvedSceneSection): Set<string> {
  return new Set(sec.elements.flatMap((e) => (e.type === 'character2d' && e.slot ? [e.slot] : [])))
}

/** Share of `b` (0 to 1) a shape drawn earlier must cover to count as the panel behind it. */
const PANEL_COVERS = 0.95

/**
 * Overlaps made on purpose (WP 2.13): a character with a picture in its own slot (the chair it
 * sits on, a desk in front), and a text on a shape drawn before it that covers all of it.
 * `a` is drawn before `b`.
 */
function meantToOverlap(a: ResolvedElement, b: ResolvedElement): boolean {
  const types = [a.type, b.type]
  if (types.includes('character2d') && types.includes('image')) {
    return a.slot !== null && a.slot === b.slot
  }
  return (
    a.type === 'shape' &&
    b.type === 'text' &&
    intersection(a.box, b.box) >= PANEL_COVERS * area(b.box)
  )
}

function visibleAt(el: ResolvedElement, t: number): boolean {
  return el.start <= t && t < el.end
}

/** Ids sharing a stack with `id` (its parent, its children, its siblings). */
function stackGroups(sec: ResolvedSceneSection): Map<string, Set<string>> {
  const group = new Map<string, Set<string>>()
  for (const el of sec.elements) {
    if (!el.stackChildren?.length) continue
    const g = new Set([el.id, ...el.stackChildren])
    for (const id of g) {
      const prev = group.get(id)
      if (prev) for (const x of prev) g.add(x)
      group.set(id, g)
    }
  }
  return group
}

function outside(box: PxBox, pct: number, W: number, H: number): Side[] {
  const mx = (W * pct) / 100
  const my = (H * pct) / 100
  const sides: Side[] = []
  if (box.x < mx - EDGE_TOLERANCE_PX) sides.push('left')
  if (box.x + box.w > W - mx + EDGE_TOLERANCE_PX) sides.push('right')
  if (box.y < my - EDGE_TOLERANCE_PX) sides.push('top')
  if (box.y + box.h > H - my + EDGE_TOLERANCE_PX) sides.push('bottom')
  return sides
}

// ---- contrast (WCAG 2 relative luminance)

function parseHex(c: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c)
  if (!m) return null
  const n = parseInt(m[1]!, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

export function contrastRatio(a: string, b: string): number | null {
  const ca = parseHex(a)
  const cb = parseHex(b)
  if (!ca || !cb) return null
  const la = luminance(ca)
  const lb = luminance(cb)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** WCAG AA: 3:1 for large text (titles, subtitles), 4.5:1 for the rest. */
function contrastMinimum(el: ResolvedElement): number {
  const role = el.source.type === 'text' ? el.source.role : 'body'
  return role === 'title' || role === 'subtitle' ? 3 : 4.5
}

/**
 * The colour behind a text, best effort (spec 5.3: text over a background colour only): its
 * own text background, else the topmost earlier shape covering its centre, else the section
 * or project background. Null when a picture or video is behind it (not checked).
 */
function colourBehind(
  el: ResolvedElement,
  below: ResolvedElement[],
  sec: ResolvedSceneSection,
  scene: ResolvedScene,
): string | null {
  if (el.textBackground) return el.textBackground
  const cx = el.box.x + el.box.w / 2
  const cy = el.box.y + el.box.h / 2
  for (let i = below.length - 1; i >= 0; i--) {
    const b = below[i]!
    if (intersection(b.box, el.box) === 0) continue
    if (b.type === 'image' || b.type === 'video' || b.type === 'character2d') return null
    const covers =
      cx >= b.box.x && cx <= b.box.x + b.box.w && cy >= b.box.y && cy <= b.box.y + b.box.h
    if (b.type === 'shape' && b.fill && covers) return b.fill
  }
  if (scene.settings.transparent) return null
  return sec.background ?? scene.settings.background
}

/** Lint the frame at global time t (spec 5.3). */
export function lint(scene: ResolvedScene, t: number): LayoutReport {
  const sec = sectionAt(scene, t)
  const W = scene.settings.width
  const H = scene.settings.height
  const issues: LayoutIssue[] = []
  if (!sec) return { t, sceneId: null, elements: [], issues, summary: 'ok' }

  const elements = sec.elements.map((e) => ({
    id: e.id,
    type: e.type,
    box: e.box,
    ...(e.slot ? { slot: e.slot } : {}),
    visible: visibleAt(e, t),
  }))
  const visible = sec.elements.filter((e) => visibleAt(e, t))
  const groups = stackGroups(sec)
  const propSlots = characterSlots(sec)

  // overlap: every pair, minus stack siblings, full-bleed and captions (5.3).
  const overlapCandidates = visible.filter((e) => e.slot !== 'full-bleed' && e.type !== 'captions')
  for (let i = 0; i < overlapCandidates.length; i++) {
    for (let j = i + 1; j < overlapCandidates.length; j++) {
      const a = overlapCandidates[i]!
      const b = overlapCandidates[j]!
      if (groups.get(a.id)?.has(b.id)) continue
      if (meantToOverlap(a, b)) continue
      const inter = intersection(covered(a), covered(b))
      if (inter === 0) continue
      const pct = (100 * inter) / Math.min(area(covered(a)), area(covered(b)))
      if (pct >= MIN_OVERLAP_PCT)
        issues.push({ kind: 'overlap', a: a.id, b: b.id, areaPct: r1(pct) })
    }
  }

  for (const [i, e] of visible.entries()) {
    if (e.text?.overflow) {
      issues.push({
        kind: 'textOverflow',
        id: e.id,
        lines: e.text.linesAllowed,
        needed: e.text.lines,
      })
    }
    const isProp = e.type === 'image' && e.slot !== null && propSlots.has(e.slot)
    if (e.slot !== 'full-bleed' && !isProp) {
      // An open hand may pass the safe line; a body that leaves the picture is a fault.
      const margin = e.drawn ? 0 : SAFE_PCT
      for (const side of outside(covered(e), margin, W, H)) {
        // Characters are bottom-anchored and cut at the waist by design (5.1).
        if (side === 'bottom' && e.type === 'character2d') continue
        issues.push({ kind: 'outsideSafe', id: e.id, side })
      }
    }
    if (e.source.type === 'text' && e.source.role === 'title') {
      for (const side of outside(e.box, TITLE_SAFE_PCT, W, H)) {
        issues.push({ kind: 'outsideTitleSafe', id: e.id, side })
      }
    }
    if (e.type === 'text' && e.color) {
      const behind = colourBehind(e, visible.slice(0, i), sec, scene)
      const ratio = behind ? contrastRatio(e.color, behind) : null
      if (ratio !== null && ratio < contrastMinimum(e)) {
        issues.push({ kind: 'lowContrast', id: e.id, ratio: Math.round(ratio * 100) / 100 })
      }
    }
  }

  return { t, sceneId: sec.id, elements, issues, summary: summarize(issues) }
}

/** Sample times of one scene where the set of visible elements can change. */
export function sampleTimes(sec: ResolvedSceneSection): number[] {
  const eps = 0.001
  const times = new Set<number>([sec.start + eps])
  for (const e of sec.elements) {
    if (e.start >= sec.start && e.start < sec.end) times.add(e.start + eps)
    if (e.end > sec.start && e.end < sec.end) times.add(e.end + eps)
  }
  return [...times].filter((t) => t < sec.end).sort((a, b) => a - b)
}

/**
 * Lint a whole scene (or every scene) at its sample times; issues are merged by identity, the
 * first time each appears is kept as `t`.
 */
export function lintScene(scene: ResolvedScene, sceneId?: string): LayoutReport[] {
  const sections = sceneId ? scene.scenes.filter((s) => s.id === sceneId) : scene.scenes
  const reports: LayoutReport[] = []
  for (const sec of sections) {
    for (const t of sampleTimes(sec)) {
      // During a transition window the previous scene is still drawn; lint the scene itself.
      if (sectionAt(scene, t)?.id !== sec.id) continue
      reports.push(lint(scene, t))
    }
  }
  return reports
}

/** Unique issues across reports, in first-seen order. */
export function uniqueIssues(reports: LayoutReport[]): LayoutIssue[] {
  const seen = new Set<string>()
  const out: LayoutIssue[] = []
  for (const r of reports) {
    for (const i of r.issues) {
      const key = JSON.stringify(i)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(i)
    }
  }
  return out
}

export function describeIssue(i: LayoutIssue): string {
  switch (i.kind) {
    case 'overlap':
      return `${i.a} overlaps ${i.b} (${i.areaPct}%)`
    case 'textOverflow':
      return `${i.id} needs ${i.needed} lines, ${i.lines} fit`
    case 'outsideSafe':
      return `${i.id} outside safe area (${i.side})`
    case 'outsideTitleSafe':
      return `${i.id} outside title-safe area (${i.side})`
    case 'lowContrast':
      return `${i.id} low contrast (${i.ratio}:1)`
  }
}

export function summarize(issues: LayoutIssue[]): string {
  if (issues.length === 0) return 'ok'
  const n = issues.length
  return `${n} issue${n === 1 ? '' : 's'}: ${issues.map(describeIssue).join(', ')}`
}
