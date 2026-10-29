import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveScene, ResolveError, validateScene, type SceneInput } from '../src/index.js'
import { fixturesDir, loadFixture } from './fixtures.js'

const m0 = () => validateScene(loadFixture('m0.json'))

describe('resolveScene(m0)', () => {
  const r = resolveScene(m0())

  it('matches the stored expected JSON', async () => {
    await expect(JSON.stringify(r, null, 2) + '\n').toMatchFileSnapshot(
      join(fixturesDir, 'm0.resolved.json'),
    )
  })

  it('derives the frame from the aspect and resolves the palette', () => {
    expect(r.settings).toMatchObject({ width: 1920, height: 1080, fps: 30, background: '#0B1021' })
    expect(r.settings.palette.muted).toBe('#8B95A7')
  })

  it('times the voice, the matched title, the offset subtitle and auto scene length', () => {
    const vo = r.audio.find((a) => a.id === 'vo1')!
    expect(vo.start).toBe(0.3)
    expect(vo.end).toBe(6.132)
    const els = Object.fromEntries(r.scenes[0]!.elements.map((e) => [e.id, e]))
    expect(els.t1!.start).toBe(0.3)
    expect(els.t1!.end).toBe(6.132) // match vo1
    expect(els.sub1!.start).toBe(0.8) // with t1 +0.5
    expect(els.sub1!.end).toBe(6.132) // until end of an auto scene = last definite end
    expect(r.scenes[0]!.duration).toBe(6.132)
    expect(r.duration).toBe(6.132)
    expect(els.bg1!.end).toBe(6.132)
  })

  it('places slot elements inside their slot boxes in pixels', () => {
    const els = Object.fromEntries(r.scenes[0]!.elements.map((e) => [e.id, e]))
    const t1 = els.t1!
    expect(t1.frame).toEqual({ x: 192, y: 183.6, w: 1536, h: 172.8 }) // title-top 10 17 80 16
    expect(t1.box.x).toBeGreaterThanOrEqual(t1.frame.x)
    expect(t1.box.x + t1.box.w).toBeLessThanOrEqual(t1.frame.x + t1.frame.w + 0.001)
    expect(t1.box.y).toBe(t1.frame.y) // top-center anchor
    expect(t1.text?.overflow).toBe(false)
    expect(t1.color).toBe('#FFFFFF')

    const logo = els.logo1!
    expect(logo.frame).toEqual({ x: 96, y: 54, w: 268.8, h: 108 }) // corner-tl 5 5 14 10
    expect(logo.box).toEqual({ x: 96, y: 54, w: 108, h: 108 }) // 256x256 contained, top-left
    expect(logo.fit).toBe('contain')

    const bg = els.bg1!
    expect(bg.box).toEqual({ x: 0, y: 0, w: 1920, h: 1080 })
    expect(bg.fit).toBe('cover')
  })

  it('changing the aspect to 9:16 moves every slot-placed element', () => {
    const scene = m0()
    const portrait = validateScene({ ...scene, settings: { ...scene.settings, aspect: '9:16' } })
    const p = resolveScene(portrait)
    expect(p.settings).toMatchObject({ width: 1080, height: 1920 })
    const before = Object.fromEntries(r.scenes[0]!.elements.map((e) => [e.id, e]))
    for (const el of p.scenes[0]!.elements) {
      if (!el.slot) continue
      expect(el.frame, el.id).not.toEqual(before[el.id]!.frame)
      expect(el.box, el.id).not.toEqual(before[el.id]!.box)
    }
    // Timing is untouched by a re-layout.
    expect(p.duration).toBe(r.duration)
  })
})

describe('resolveScene: timing words', () => {
  const base = (elements: unknown[], extra: Partial<SceneInput> = {}): SceneInput =>
    ({
      version: 1,
      scenes: [{ id: 's1', duration: 10, elements }],
      ...extra,
    }) as SceneInput

  it('after, with, offsets, until end, and scene chaining with a transition overlap', () => {
    const scene = validateScene({
      version: 1,
      scenes: [
        {
          id: 's1',
          duration: 4,
          elements: [
            {
              id: 'a',
              type: 'shape',
              shape: 'rect',
              fill: 'brand',
              timeline: { start: 1, duration: 2 },
              placement: { slot: 'split-left' },
            },
            {
              id: 'b',
              type: 'shape',
              shape: 'rect',
              fill: 'accent',
              timeline: { start: 'after a +0.5' },
              placement: { slot: 'split-right' },
            },
          ],
        },
        {
          id: 's2',
          duration: 3,
          transitionIn: { name: 'crossfade', duration: 1 },
          elements: [
            {
              id: 'c',
              type: 'shape',
              shape: 'rounded',
              fill: 'fg',
              timeline: { start: 'with a -0.5', duration: 'until end' },
              placement: { slot: 'title-center' },
            },
          ],
        },
      ],
    })
    const r = resolveScene(scene)
    const [s1, s2] = r.scenes
    expect(s1!.start).toBe(0)
    expect(s1!.end).toBe(4)
    expect(s2!.start).toBe(3) // 4 - 1 s crossfade overlap
    expect(s2!.end).toBe(6)
    expect(r.duration).toBe(6)
    const ids = Object.fromEntries([...s1!.elements, ...s2!.elements].map((e) => [e.id, e]))
    expect(ids.a).toMatchObject({ start: 1, end: 3 })
    expect(ids.b).toMatchObject({ start: 3.5, end: 4 }) // until end of its scene by default
    expect(ids.c).toMatchObject({ start: 0.5, end: 6, localStart: -2.5 }) // cross-scene reference, global seconds
  })

  it('a video without a duration lasts as long as its asset, trimmed', () => {
    const scene = validateScene(
      base(
        [
          {
            id: 'v',
            type: 'video',
            asset: 'clip',
            timeline: { start: 0 },
            placement: { slot: 'full-bleed' },
          },
          {
            id: 'v2',
            type: 'video',
            asset: 'clip',
            trim: { start: 1, end: 3 },
            timeline: { start: 'after v' },
            placement: { slot: 'split-right' },
          },
        ],
        {
          assets: [
            {
              id: 'clip',
              kind: 'video',
              src: 'media/clip.mp4',
              meta: { duration: 5, width: 1280, height: 720 },
            },
          ],
        },
      ),
    )
    const r = resolveScene(scene)
    const [v, v2] = r.scenes[0]!.elements
    expect(v).toMatchObject({ start: 0, end: 5 })
    expect(v2).toMatchObject({ start: 5, end: 7 })
    expect(v!.box).toEqual({ x: 0, y: 0, w: 1920, h: 1080 })
    expect(v2!.box.w / v2!.box.h).toBeCloseTo(16 / 9, 3)
  })

  it('auto scene with nothing definite is an error naming the scene', () => {
    const scene = validateScene({
      version: 1,
      scenes: [
        {
          id: 'loose',
          duration: 'auto',
          elements: [
            {
              id: 'x',
              type: 'shape',
              shape: 'rect',
              fill: 'bg',
              timeline: { start: 0, duration: 'until end' },
              placement: { slot: 'full-bleed' },
            },
          ],
        },
      ],
    })
    expect(() => resolveScene(scene)).toThrow(/scene "loose" has duration "auto"/)
  })

  it('a cycle that slips past validation is still caught by the resolver', () => {
    // Build a parsed scene by hand, bypassing the schema's graph check.
    const scene = validateScene(
      base([
        {
          id: 'p',
          type: 'shape',
          shape: 'rect',
          fill: 'bg',
          timeline: { start: 0, duration: 1 },
          placement: { slot: 'title-top' },
        },
        {
          id: 'q',
          type: 'shape',
          shape: 'rect',
          fill: 'bg',
          timeline: { start: 'after p' },
          placement: { slot: 'title-center' },
        },
      ]),
    )
    ;(scene.scenes[0]!.elements[0]!.timeline as { start: string }).start = 'after q'
    expect(() => resolveScene(scene)).toThrow(ResolveError)
    try {
      resolveScene(scene)
    } catch (e) {
      expect((e as ResolveError).ids.sort()).toEqual(['p', 'q'])
    }
  })
})

describe('resolveScene: text fit and stack', () => {
  it('shrinks long titles toward the role minimum and reports overflow honestly', () => {
    const long = 'A'.repeat(200)
    const scene = validateScene({
      version: 1,
      scenes: [
        {
          id: 's1',
          duration: 3,
          elements: [
            {
              id: 'short',
              type: 'text',
              text: 'Hi',
              role: 'title',
              timeline: { start: 0 },
              placement: { slot: 'title-top' },
            },
            {
              id: 'long',
              type: 'text',
              text: long,
              role: 'title',
              maxLines: 1,
              timeline: { start: 0 },
              placement: { slot: 'title-top' },
            },
            {
              id: 'xl',
              type: 'text',
              text: 'Big',
              role: 'title',
              size: 'xxl',
              timeline: { start: 0 },
              placement: { slot: 'title-center' },
            },
          ],
        },
      ],
    })
    const r = resolveScene(scene)
    const [short, long1, xl] = r.scenes[0]!.elements
    expect(short!.text).toMatchObject({ fontSize: 96, lines: 1, overflow: false })
    expect(long1!.text!.fontSize).toBe(56) // role minimum
    expect(long1!.text!.overflow).toBe(true) // still does not fit on one line; never clipped silently
    expect(xl!.text!.fontSize).toBe(192)
  })

  it('stack lays children under the parent with the gap, aligned to the parent', () => {
    const scene = validateScene({
      version: 1,
      scenes: [
        {
          id: 's1',
          duration: 3,
          elements: [
            {
              id: 'title',
              type: 'text',
              text: 'Title',
              role: 'title',
              timeline: { start: 0 },
              placement: { slot: 'title-center', stack: { with: ['sub'], gap: '2%' } },
            },
            {
              id: 'sub',
              type: 'text',
              text: 'Subtitle',
              role: 'subtitle',
              timeline: { start: 0 },
              placement: { slot: 'title-center' },
            },
          ],
        },
      ],
    })
    const r = resolveScene(scene)
    const [title, sub] = r.scenes[0]!.elements
    expect(sub!.box.y).toBeCloseTo(title!.box.y + title!.box.h + 21.6, 3)
    expect(sub!.box.x + sub!.box.w / 2).toBeCloseTo(title!.box.x + title!.box.w / 2, 3)
    expect(title!.stackChildren).toEqual(['sub'])
  })

  it('nudge and scale adjust the box without changing the slot', () => {
    const scene = validateScene({
      version: 1,
      scenes: [
        {
          id: 's1',
          duration: 3,
          elements: [
            {
              id: 'a',
              type: 'shape',
              shape: 'rect',
              fill: 'brand',
              timeline: { start: 0 },
              placement: { slot: 'split-left' },
            },
            {
              id: 'b',
              type: 'shape',
              shape: 'rect',
              fill: 'brand',
              timeline: { start: 0 },
              placement: { slot: 'split-left', scale: 0.5, nudge: { x: '5%', y: '-2%' } },
            },
          ],
        },
      ],
    })
    const r = resolveScene(scene)
    const [a, b] = r.scenes[0]!.elements
    expect(b!.slot).toBe('split-left')
    expect(b!.box.w).toBeCloseTo(a!.box.w / 2, 3)
    expect(b!.box.h).toBeCloseTo(a!.box.h / 2, 3)
    expect(b!.box.x).toBeCloseTo(a!.box.x + a!.box.w / 4 + 96, 3)
    expect(b!.box.y).toBeCloseTo(a!.box.y + a!.box.h / 4 - 21.6, 3)
  })
})
