// WP 2.13: what the first real video showed. A text's panel is part of its box; an action can be
// asked to finish; the layout check measures a character's body and knows a prop and a panel.
import { describe, expect, it } from 'vitest'
import {
  buildSpriteTimeline,
  lintScene,
  resolveScene,
  uniqueIssues,
  validateScene,
  type CharacterInfoT,
} from '../src/index.js'

const body = { x: 700, y: 150, width: 700, height: 1920 }
const info: CharacterInfoT = {
  name: 'nikki',
  fps: 30,
  size: { width: 2160, height: 2160 },
  groundY: 2073,
  actions: {
    idle: { start: 0, end: 2, default: true, bounds: body },
    sit: { start: 2, end: 7, loop: { start: 3, end: 5 }, bounds: body },
    talk: { start: 7, end: 9, speech: { moving: 9 }, bounds: { ...body, x: 100, width: 1960 } },
  },
}
const nikki = (extra: object = {}) => ({
  id: 'n',
  type: 'character2d',
  asset: 'nikki',
  actions: [{ name: 'idle' }],
  timeline: { start: 0, duration: 'until end' },
  placement: { slot: 'character-right' },
  ...extra,
})
const chair = (slot: string) => ({
  id: 'chair',
  type: 'image',
  asset: 'chair',
  timeline: { start: 0, duration: 'until end' },
  placement: { slot },
})
const text = (extra: object = {}) => ({
  id: 't',
  type: 'text',
  text: 'Make her jacket orange',
  role: 'subtitle',
  timeline: { start: 0, duration: 'until end' },
  placement: { slot: 'split-left' },
  ...extra,
})
const resolved = (elements: unknown[], meta: object = {}) =>
  resolveScene(
    validateScene({
      version: 1,
      assets: [
        {
          id: 'nikki',
          kind: 'character2d',
          src: 'assets://characters/nikki',
          meta: {
            width: 2160,
            height: 2160,
            fps: 30,
            groundY: 2073,
            actions: info.actions,
            ...meta,
          },
        },
        { id: 'chair', kind: 'image', src: 'media/chair.png', meta: { width: 2160, height: 2073 } },
      ],
      scenes: [{ id: 's1', duration: 6, elements }],
    }),
  )
const issues = (elements: unknown[]) => uniqueIssues(lintScene(resolved(elements)))
const el = (elements: unknown[], id: string) =>
  resolved(elements).scenes[0]!.elements.find((e) => e.id === id)!

describe('text background panel', () => {
  it('the box grows by the padding on each side; radius alone changes no size', () => {
    const plain = el([text()], 't')
    const padded = el([text({ background: { color: 'white', padding: 30, radius: 20 } })], 't')
    expect(padded.box.w).toBeCloseTo(plain.box.w + 60, 1)
    expect(padded.box.h).toBeCloseTo(plain.box.h + 60, 1)
    expect(padded.textPanel).toEqual({ padding: 30, radius: 20 })
    const round = el([text({ background: { color: 'white', radius: 20 } })], 't')
    expect(round.box).toEqual(plain.box)
  })

  it('without padding or radius the colour stays a highlight behind the lines', () => {
    const e = el([text({ background: { color: 'white' } })], 't')
    expect(e.textBackground).toBeDefined()
    expect(e.textPanel).toBeUndefined()
  })

  it('padding and radius follow the element scale', () => {
    const placement = { slot: 'split-left', scale: 1.5 }
    const e = el(
      [text({ placement, background: { color: 'white', padding: 20, radius: 10 } })],
      't',
    )
    expect(e.textPanel).toEqual({ padding: 30, radius: 15 })
  })
})

describe('finish: an action played to its end', () => {
  it('sit alone: one pass with its exit, then the resting action to the element end', () => {
    const t = buildSpriteTimeline(info, [{ name: 'sit', finish: true }], 6)
    expect(t.segments.map((s) => [s.action, s.kind, s.from, s.to])).toEqual([
      ['sit', 'intro', 0, 1],
      ['sit', 'loop', 1, 3],
      ['sit', 'exit', 3, 5],
      ['idle', 'loop', 5, 6],
    ])
    expect(t.actions.map((a) => a.name)).toEqual(['sit', 'idle'])
  })

  it('as many whole loops as fit come before the exit; a full element has nothing after it', () => {
    const t = buildSpriteTimeline(info, [{ name: 'sit', finish: true }], 9)
    expect(t.actions).toEqual([{ name: 'sit', from: 0, to: 9, loops: 3, truncated: false }])
    expect(t.segments.at(-1)).toMatchObject({ kind: 'exit', from: 7, to: 9 })
  })

  it('an element too short for the exit says the action was cut', () => {
    const t = buildSpriteTimeline(info, [{ name: 'sit', finish: true }], 4)
    expect(t.actions[0]).toMatchObject({ name: 'sit', to: 4, truncated: true })
  })

  it('the same action again starts from its intro once finished', () => {
    const t = buildSpriteTimeline(info, [{ name: 'sit', finish: true }, { name: 'sit' }], 10)
    expect(t.segments.map((s) => s.kind)).toEqual([
      'intro',
      'loop',
      'exit',
      'intro',
      'loop',
      'loop',
    ])
  })

  it('while speaking, the time left never goes to idle (D18)', () => {
    const speech: [number, number][] = [[0, 5]]
    const t = buildSpriteTimeline(info, [{ name: 'talk', finish: true, duration: 2 }], 5, {
      speech,
    })
    expect(t.actions.map((a) => a.name)).toEqual(['talk', 'talk'])
  })
})

describe('layout check: no false alarms, real faults kept', () => {
  it('a character on its chair is clean; a chair in another slot over her is not', () => {
    expect(issues([chair('character-right'), nikki()])).toEqual([])
    const bad = issues([
      {
        ...chair('character-left'),
        placement: { x: '55%', y: '20%', width: '40%', height: '70%' },
      },
      nikki(),
    ])
    expect(bad).toContainEqual(expect.objectContaining({ kind: 'overlap', a: 'chair', b: 'n' }))
  })

  it('text in the empty margin of her frame is clean; text on her body is reported', () => {
    const beside = resolved([nikki()]).scenes[0]!.elements[0]!
    expect(beside.drawn!.w).toBeLessThan(beside.box.w / 2)
    const at = (x: number) =>
      issues([
        nikki(),
        text({ text: 'Hi', placement: { x, y: 500, width: 90, height: 80 } }),
      ]).filter((i) => i.kind === 'overlap')
    expect(at(beside.box.x + 10)).toEqual([])
    expect(at(beside.drawn!.x + beside.drawn!.w / 2)).toHaveLength(1)
  })

  it('a hand may pass the safe line; a body out of the picture is reported', () => {
    const big = (scale: number, nudge = '0%') =>
      issues([nikki({ placement: { slot: 'character-right', scale, nudge: { x: nudge } } })])
    expect(big(1.3)).toEqual([])
    expect(big(1.3, '20%')).toContainEqual({ kind: 'outsideSafe', id: 'n', side: 'right' })
  })

  it('a character without bounds is still measured by its frame', () => {
    const actions = { idle: { start: 0, end: 2 } }
    const r = resolved([nikki({ placement: { slot: 'character-right', scale: 1.3 } })], { actions })
    expect(r.scenes[0]!.elements[0]!.drawn).toBeUndefined()
    expect(uniqueIssues(lintScene(r)).map((i) => i.kind)).toContain('outsideSafe')
  })

  it('a mirrored character is measured where it is drawn', () => {
    const actions = { idle: { start: 0, end: 2, bounds: { ...body, x: 200 } } }
    const left = (mirror: boolean) => {
      const e = resolved([nikki({ mirror })], { actions }).scenes[0]!.elements[0]!
      return (e.drawn!.x - e.box.x) / e.box.w
    }
    expect(left(false)).toBeCloseTo(200 / 2160, 2)
    expect(left(true)).toBeCloseTo((2160 - 900) / 2160, 2)
  })

  it('text on a shape that holds it is clean; a shape across half of it is reported', () => {
    const box = (width: number) => ({
      id: 'b',
      type: 'shape',
      shape: 'rounded',
      fill: 'white',
      timeline: { start: 0, duration: 'until end' },
      placement: { x: 200, y: 400, width, height: 300 },
    })
    const t = text({ color: 'black', placement: { x: 250, y: 450, width: 600, height: 200 } })
    expect(issues([box(800), t])).toEqual([])
    expect(issues([box(250), t]).map((i) => i.kind)).toContain('overlap')
  })
})
