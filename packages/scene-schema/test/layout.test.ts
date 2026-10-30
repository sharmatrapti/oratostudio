import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  addElement,
  alignTo,
  contrastRatio,
  fitLadder,
  lint,
  lintScene,
  moveTo,
  nudge,
  OpError,
  patchElement,
  removeElement,
  resize,
  resolveScene,
  ResolveError,
  setSettings,
  stack,
  tableMeasure,
  textHeight,
  uniqueIssues,
  validateScene,
  type LayoutIssue,
  type Scene,
} from '../src/index.js'
import { fixturesDir } from './fixtures.js'

/** One 16:9 scene, 4 s, with the given elements over a plain background. */
function sceneWith(elements: unknown[], settings: Record<string, unknown> = {}): Scene {
  return validateScene({
    version: 1,
    settings: { aspect: '16:9', ...settings },
    assets: [
      { id: 'logo', kind: 'image', src: 'media/logo.png', meta: { width: 256, height: 256 } },
      { id: 'bg', kind: 'image', src: 'media/background.png', meta: { width: 1920, height: 1080 } },
    ],
    scenes: [{ id: 's1', duration: 4, elements }],
    audio: [],
  })
}

const at = { start: 0, duration: 'until end' }
const text = (id: string, t: string, placement: object, extra: object = {}) => ({
  id,
  type: 'text',
  text: t,
  role: 'title',
  timeline: at,
  placement,
  ...extra,
})

function issuesOf(scene: Scene): LayoutIssue[] {
  return uniqueIssues(lintScene(resolveScene(scene)))
}

describe('table measurer (Fabric 7 wrap over Inter advances)', () => {
  it('uses Fabric line boxes: 1.13 x size, lineHeight between lines', () => {
    expect(textHeight(1, 100, 1.2)).toBeCloseTo(113)
    expect(textHeight(3, 40, 1.5)).toBeCloseTo(180.8)
    const m = tableMeasure({
      text: 'One line',
      font: 'Inter',
      fontSize: 96,
      weight: 700,
      maxWidth: 1600,
      lineHeight: 1.2,
    })
    expect(m.lines).toBe(1)
    expect(m.height).toBeCloseTo(108.48)
    // The page measured 359.7 px with kerning; the table has none.
    expect(m.width).toBeGreaterThan(350)
    expect(m.width).toBeLessThan(370)
  })
  it('wraps at the widest word when a word is wider than the box', () => {
    // Fabric widens the wrap to the widest word: "is long" then fits on the second line.
    const m = tableMeasure({
      text: 'Supercalifragilistic is long',
      font: 'Inter',
      fontSize: 40,
      weight: 400,
      maxWidth: 50,
      lineHeight: 1.2,
    })
    expect(m.lines).toBe(2)
  })
  it('keeps hard line breaks', () => {
    const m = tableMeasure({
      text: 'a\nb',
      font: 'Inter',
      fontSize: 40,
      weight: 400,
      maxWidth: 1000,
      lineHeight: 1.2,
    })
    expect(m.lines).toBe(2)
  })
  it('the fit ladder steps down by 0.92 to the minimum', () => {
    const l = fitLadder(100, 70)
    expect(l[0]).toBe(100)
    expect(l[1]).toBeCloseTo(92)
    expect(l.at(-1)).toBe(70)
  })
})

describe('lint: crafted fixtures (spec 5.3)', () => {
  it('a clean layout reports ok', () => {
    const s = sceneWith([
      { id: 'bg1', type: 'image', asset: 'bg', timeline: at, placement: { slot: 'full-bleed' } },
      text('t1', 'Hello', { slot: 'title-top' }),
      { id: 'logo1', type: 'image', asset: 'logo', timeline: at, placement: { slot: 'corner-br' } },
    ])
    const r = lint(resolveScene(s), 1)
    expect(r.issues).toEqual([])
    expect(r.summary).toBe('ok')
    expect(r.elements.map((e) => e.id)).toEqual(['bg1', 't1', 'logo1'])
  })

  it('reports an overlap with the share of the smaller box; full-bleed never overlaps', () => {
    const s = sceneWith([
      { id: 'bg1', type: 'image', asset: 'bg', timeline: at, placement: { slot: 'full-bleed' } },
      {
        id: 'a',
        type: 'shape',
        shape: 'rect',
        fill: 'accent',
        timeline: at,
        placement: { x: 200, y: 200, width: 400, height: 200 },
      },
      {
        id: 'b',
        type: 'shape',
        shape: 'rect',
        fill: 'brand',
        timeline: at,
        placement: { x: 500, y: 300, width: 200, height: 200 },
      },
    ])
    const r = lint(resolveScene(s), 1)
    // Intersection 100 x 100 = 10000 of the smaller box 40000: 25%.
    expect(r.issues).toEqual([{ kind: 'overlap', a: 'a', b: 'b', areaPct: 25 }])
    expect(r.summary).toBe('1 issue: a overlaps b (25%)')
  })

  it('does not report overlaps between stack siblings, or with hidden elements', () => {
    const s = sceneWith([
      text('t1', 'Title', { slot: 'title-center', stack: { with: ['t2'], gap: '-5%' } }),
      text('t2', 'Under it', { slot: 'title-center' }, { role: 'subtitle' }),
      { ...text('t3', 'Later', { slot: 'title-center' }), timeline: { start: 3, duration: 1 } },
    ])
    expect(lint(resolveScene(s), 1).issues).toEqual([])
    const later = lint(resolveScene(s), 3.5).issues
    expect(later.map((i) => i.kind)).toContain('overlap')
  })

  it('reports text overflow with the lines that fit and the lines needed', () => {
    const long = 'This sentence is far too long to ever fit into one small corner of the frame'
    const s = sceneWith([text('t1', long, { slot: 'corner-tl' })])
    const issue = issuesOf(s).find((i) => i.kind === 'textOverflow')
    expect(issue).toBeDefined()
    if (issue?.kind !== 'textOverflow') throw new Error('no overflow')
    expect(issue.needed).toBeGreaterThan(issue.lines)
  })

  it('maxLines forces overflow when the text needs more lines', () => {
    const s = sceneWith([
      text(
        't1',
        'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty',
        { slot: 'lower-third' },
        { role: 'body', maxLines: 1 },
      ),
    ])
    expect(issuesOf(s)).toContainEqual(
      expect.objectContaining({ kind: 'textOverflow', id: 't1', lines: 1 }),
    )
  })

  it('reports each side outside the safe area, and titles outside title-safe', () => {
    const s = sceneWith([
      {
        id: 'sh1',
        type: 'shape',
        shape: 'rect',
        fill: 'accent',
        timeline: at,
        placement: { x: 10, y: 500, width: 300, height: 600 },
      },
      text('t1', 'Edge', { x: '6%', y: '6%', width: '30%', height: '10%' }),
    ])
    const issues = issuesOf(s)
    expect(issues).toContainEqual({ kind: 'outsideSafe', id: 'sh1', side: 'left' })
    expect(issues).toContainEqual({ kind: 'outsideSafe', id: 'sh1', side: 'bottom' })
    expect(issues).toContainEqual({ kind: 'outsideTitleSafe', id: 't1', side: 'left' })
    expect(issues).toContainEqual({ kind: 'outsideTitleSafe', id: 't1', side: 'top' })
    expect(issues).not.toContainEqual(expect.objectContaining({ kind: 'outsideSafe', id: 't1' }))
  })

  it('reports low contrast over a colour, not over a picture', () => {
    const grey = sceneWith([
      text('t1', 'Hard to read', { slot: 'title-top' }, { color: '#20263A' }),
    ])
    const low = issuesOf(grey).find((i) => i.kind === 'lowContrast')
    expect(low).toMatchObject({ id: 't1' })
    const overPicture = sceneWith([
      { id: 'bg1', type: 'image', asset: 'bg', timeline: at, placement: { slot: 'full-bleed' } },
      text('t1', 'Hard to read', { slot: 'title-top' }, { color: '#20263A' }),
    ])
    expect(issuesOf(overPicture).find((i) => i.kind === 'lowContrast')).toBeUndefined()
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21)
  })

  it('lints every sample time of a scene and merges repeated issues', () => {
    const s = sceneWith([
      {
        id: 'a',
        type: 'shape',
        shape: 'rect',
        fill: 'accent',
        timeline: at,
        placement: { x: 200, y: 200, width: 400, height: 200 },
      },
      {
        id: 'b',
        type: 'shape',
        shape: 'rect',
        fill: 'brand',
        timeline: { start: 1, duration: 2 },
        placement: { x: 500, y: 300, width: 200, height: 200 },
      },
    ])
    const reports = lintScene(resolveScene(s))
    expect(reports.map((r) => r.t)).toEqual([0.001, 1.001, 3.001])
    expect(uniqueIssues(reports)).toHaveLength(1)
  })
})

describe('ops (FR-11, FR-13)', () => {
  const base = sceneWith([
    text('t1', 'Title', { slot: 'title-top' }),
    text('t2', 'Sub', { slot: 'lower-third' }, { role: 'subtitle' }),
    { id: 'logo1', type: 'image', asset: 'logo', timeline: at, placement: { slot: 'corner-bl' } },
  ])
  // Loosely typed view for assertions on fields of different element types.
  const el = (s: Scene, id: string) =>
    s.scenes[0]!.elements.find((e) => e.id === id) as unknown as {
      size?: unknown
      placement: Record<string, unknown> & { scale?: number; nudge?: unknown; stack?: unknown }
    }

  it('resize steps text through size words and pictures through scales', () => {
    let s = resize(base, 't1', 'larger')
    expect(el(s, 't1').size).toBe('l')
    s = resize(s, 't1', 'xxl')
    expect(() => resize(s, 't1', 'larger')).toThrow(/already the largest size \(xxl\)/)
    s = resize(s, 'logo1', 'smaller')
    expect(el(s, 'logo1').placement.scale).toBe(0.75)
    s = resize(s, 'logo1', 'larger')
    expect(el(s, 'logo1').placement.scale).toBeUndefined()
  })

  it('nudge adds percentages and persists them as words, not pixels', () => {
    let s = nudge(base, 't1', { x: 2 })
    s = nudge(s, 't1', { x: '1.5%', y: -3 })
    expect(el(s, 't1').placement.nudge).toEqual({ x: '3.5%', y: '-3%' })
    s = nudge(s, 't1', { x: '-3.5%', y: '3%' })
    expect(el(s, 't1').placement.nudge).toBeUndefined()
  })

  it('moveTo puts an element in a slot and drops pixel and relative positioning', () => {
    const s = moveTo(nudge(base, 'logo1', { x: 2 }), 'logo1', 'corner-tr')
    expect(el(s, 'logo1').placement).toEqual({ slot: 'corner-tr' })
  })

  it('alignTo lines edges up with another element or the safe area', () => {
    let s = alignTo(base, 't2', 't1', 'left')
    let r = resolveScene(s).scenes[0]!.elements
    expect(r.find((e) => e.id === 't2')!.box.x).toBeCloseTo(r.find((e) => e.id === 't1')!.box.x)
    s = alignTo(base, 'logo1', 'frame', 'right')
    r = resolveScene(s).scenes[0]!.elements
    const logo = r.find((e) => e.id === 'logo1')!
    expect(logo.box.x + logo.box.w).toBeCloseTo(1920 * 0.95)
    expect(() => alignTo(base, 't1', 'nope', 'left')).toThrow(OpError)
  })

  it('an alignTo cycle is a resolve error naming both ids', () => {
    const s = alignTo(alignTo(base, 't1', 't2', 'left'), 't2', 't1', 'left')
    expect(() => resolveScene(s)).toThrow(ResolveError)
    expect(() => resolveScene(s)).toThrow(/"t1" and "t2"|"t2" and "t1"/)
  })

  it('stack lays children under the parent with a gap word, in the parent slot', () => {
    const s = stack(base, 't1', ['t2'], 'small')
    expect(el(s, 't1').placement.stack).toEqual({ with: ['t2'], gap: '2%' })
    expect(el(s, 't2').placement.slot).toBe('title-top')
    const r = resolveScene(s).scenes[0]!.elements
    const t1 = r.find((e) => e.id === 't1')!
    const t2 = r.find((e) => e.id === 't2')!
    expect(t2.box.y).toBeCloseTo(t1.box.y + t1.box.h + 1080 * 0.02)
  })

  it('patch, add and remove validate the result and keep stacks consistent', () => {
    expect(() => patchElement(base, 't1', { role: 'headline' })).toThrow()
    let s = addElement(base, text('t3', 'New', { slot: 'caption' }, { role: 'caption' }))
    expect(s.scenes[0]!.elements.map((e) => e.id)).toEqual(['t1', 't2', 'logo1', 't3'])
    expect(() => addElement(s, text('t3', 'Again', { slot: 'caption' }))).toThrow(/already used/)
    s = removeElement(stack(s, 't1', ['t2']), 't2')
    expect(el(s, 't1').placement.stack).toBeUndefined()
    expect(() => removeElement(s, 't9')).toThrow(/unknown element "t9"/)
  })

  it('setSettings with a new aspect re-derives the frame size', () => {
    const s = setSettings(sceneWith([], { width: 1280, height: 720 }), { aspect: '9:16' })
    const r = resolveScene(s)
    expect([r.settings.width, r.settings.height]).toEqual([1080, 1920])
  })
})

describe('the ten edits (PRD section 7), driven through the ops', () => {
  const start = validateScene(
    JSON.parse(readFileSync(join(fixturesDir, 'ten-edits-start.json'), 'utf8')),
  )

  /** The PRD's ten prompts as op calls; edit 6 replaces the picture backdrop with a colour. */
  const EDITS: [string, (s: Scene) => Scene][] = [
    ['Make the title bigger.', (s) => resize(s, 'title', 'larger')],
    ['Put the logo in the top right corner.', (s) => moveTo(s, 'logo', 'corner-tr')],
    [
      'Move the subtitle under the title with a small gap.',
      (s) => stack(s, 'title', ['subtitle'], 'small'),
    ],
    [
      'Make the title come in word by word from the top.',
      (s) =>
        patchElement(s, 'title', {
          animations: [{ type: 'in', preset: 'slide-top', split: { by: 'word', stagger: 0.08 } }],
        }),
    ],
    [
      'Start the subtitle half a second after the title.',
      (s) => patchElement(s, 'subtitle', { timeline: { start: 'with title +0.5' } }),
    ],
    [
      'Change the background to dark navy.',
      (s) => setSettings(removeElement(s, 'bg1'), { background: 'bg' }),
    ],
    ['Make the logo smaller.', (s) => resize(s, 'logo', 'smaller')],
    ['Use the brand colour for the title.', (s) => patchElement(s, 'title', { color: 'brand' })],
    [
      'Add a lower-third with my name.',
      (s) =>
        addElement(s, {
          id: 'name',
          type: 'text',
          text: 'Your Name',
          role: 'subtitle',
          timeline: { start: 0, duration: 'until end' },
          placement: { slot: 'lower-third' },
        }),
    ],
    ['Make the whole video 9:16.', (s) => setSettings(s, { aspect: '9:16' })],
  ]

  it('starts clean', () => {
    expect(issuesOf(start)).toEqual([])
  })

  for (const [i, [prompt]] of EDITS.entries()) {
    it(`edit ${i + 1}: "${prompt}" leaves zero linter issues`, () => {
      let s = start
      for (const [, op] of EDITS.slice(0, i + 1)) s = op(s)
      const issues = issuesOf(s)
      if (issues.length) {
        const r = resolveScene(s)
        console.log(
          prompt,
          JSON.stringify(issues),
          JSON.stringify(
            r.scenes[0]!.elements.map((e) => [
              e.id,
              e.slot,
              e.box,
              e.text?.fontSize,
              e.text?.lines,
            ]),
          ),
          JSON.stringify(r.slots['title-center']),
          JSON.stringify(r.slots['lower-third']),
        )
      }
      expect(issues).toEqual([])
    })
  }
})
