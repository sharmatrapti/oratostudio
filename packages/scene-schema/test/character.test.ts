import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  actionCrop,
  buildSpriteTimeline,
  CharacterError,
  defaultAction,
  onePassDuration,
  parseCharacterInfo,
  parseScene,
  pickCharacterFile,
  resolveScene,
  spriteFrameAt,
  validateScene,
  type CharacterInfoT,
  type SceneInput,
} from '../src/index.js'
import { fixturesDir } from './fixtures.js'

const charactersDir = join(fixturesDir, '..', 'characters')
const loadInfo = (name: string): unknown =>
  JSON.parse(readFileSync(join(charactersDir, name, 'info.json'), 'utf8'))

const nikki = (): CharacterInfoT => {
  const r = parseCharacterInfo(loadInfo('nikki-shaped'))
  if (!r.ok) throw new Error(r.errors.join('\n'))
  return r.info
}

const FRAME = 1 / 30

describe('info.json loader', () => {
  it('a vendor-shaped info.json (name, fps, size, actions only) loads', () => {
    const r = parseCharacterInfo(loadInfo('vendor-shaped'))
    expect(r.ok, JSON.stringify(r)).toBe(true)
    if (!r.ok) return
    expect(r.info.facing).toBeUndefined()
    expect(r.info.tint).toBeUndefined()
    expect(defaultAction(r.info)).toBe('Idle')
    expect(actionCrop(r.info, 'Talking')).toEqual({ x: 0, y: 0, width: 2160, height: 2160 })
  })

  it('a Nikki-shaped info.json loads with facing, groundY, seatY and tint', () => {
    const info = nikki()
    expect(info).toMatchObject({
      facing: 'right',
      groundY: 2074,
      seatY: 1500,
      tint: { mask: 'mask', default: '#3B6EA8' },
    })
    expect(defaultAction(info)).toBe('idle')
  })

  it('the first action is the default when none is marked', () => {
    const r = parseCharacterInfo({
      name: 'x',
      fps: 30,
      size: { width: 10, height: 10 },
      actions: { wave: { start: 0, end: 1 }, idle: { start: 1, end: 2 } },
    })
    expect(r.ok && defaultAction(r.info)).toBe('wave')
  })

  it('rejects a loop outside its action, a backwards action, two defaults and a bad tint colour', () => {
    const base = { name: 'x', fps: 30, size: { width: 10, height: 10 } }
    const bad = (actions: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
      const r = parseCharacterInfo({ ...base, actions, ...extra })
      expect(r.ok).toBe(false)
      return r.ok ? [] : r.errors
    }
    expect(bad({ wave: { start: 1, end: 3, loop: { start: 0.5, end: 2 } } })).toEqual([
      'actions.wave.loop: loop 0.5..2 must lie inside the action 1..3',
    ])
    expect(bad({ wave: { start: 3, end: 1 } })).toEqual([
      'actions.wave.end: end 1 must be after start 3',
    ])
    expect(
      bad({ a: { start: 0, end: 1, default: true }, b: { start: 1, end: 2, default: true } }),
    ).toEqual(['actions: only one action can be the default; found a, b'])
    expect(bad({ a: { start: 0, end: 1 } }, { tint: { mask: 'mask', default: 'blu' } })[0]).toMatch(
      /^tint.default: colour "blu" unknown; did you mean "blue"\?/,
    )
    expect(bad({})).toEqual(['actions: a character needs at least one action'])
  })
})

describe('sprite timeline: action to video time', () => {
  it('no actions means the default action looping to the element end', () => {
    const t = buildSpriteTimeline(nikki(), [], 10)
    expect(t.actions).toEqual([{ name: 'idle', from: 0, to: 10, loops: 3, truncated: false }])
    expect(t.segments).toEqual([
      { action: 'idle', kind: 'loop', from: 0, to: 4, videoFrom: 0 },
      { action: 'idle', kind: 'loop', from: 4, to: 8, videoFrom: 0 },
      { action: 'idle', kind: 'loop', from: 8, to: 10, videoFrom: 0 },
    ])
    expect(t.duration).toBe(10)
  })

  it("'auto' is one pass: intro, one loop, exit when the next action differs; the last action fills", () => {
    const t = buildSpriteTimeline(nikki(), [{ name: 'wave' }, { name: 'talk' }], 10)
    expect(t.actions).toEqual([
      { name: 'wave', from: 0, to: 2, loops: 1, truncated: false },
      { name: 'talk', from: 2, to: 10, loops: 3, truncated: false },
    ])
    expect(t.segments).toEqual([
      { action: 'wave', kind: 'intro', from: 0, to: 0.4, videoFrom: 7.6 },
      { action: 'wave', kind: 'loop', from: 0.4, to: 1.6, videoFrom: 8 },
      { action: 'wave', kind: 'exit', from: 1.6, to: 2, videoFrom: 9.2 },
      { action: 'talk', kind: 'intro', from: 2, to: 2.3, videoFrom: 4 },
      { action: 'talk', kind: 'loop', from: 2.3, to: 5.3, videoFrom: 4.3 },
      { action: 'talk', kind: 'loop', from: 5.3, to: 8.3, videoFrom: 4.3 },
      { action: 'talk', kind: 'loop', from: 8.3, to: 10, videoFrom: 4.3 },
    ])
    // The last action never plays its exit.
    expect(t.segments.filter((s) => s.action === 'talk' && s.kind === 'exit')).toEqual([])
  })

  it('a numeric duration snaps to whole loops so the cut to the next action is on a loop boundary', () => {
    // wave: intro 0.4, loop 1.2, exit 0.4. 3 s asked: (3 - 0.8) / 1.2 = 1.83 -> 2 loops -> 3.2 s.
    const t = buildSpriteTimeline(nikki(), [{ name: 'wave', duration: 3 }, { name: 'idle' }], 10)
    expect(t.actions[0]).toEqual({ name: 'wave', from: 0, to: 3.2, loops: 2, truncated: false })
    expect(t.actions[1]).toMatchObject({ name: 'idle', from: 3.2, to: 10 })
    const exit = t.segments.find((s) => s.kind === 'exit')!
    expect(exit).toEqual({ action: 'wave', kind: 'exit', from: 2.8, to: 3.2, videoFrom: 9.2 })
    // 1 s asked: (1 - 0.8) / 1.2 -> 0 loops, but at least one loop always plays.
    const short = buildSpriteTimeline(
      nikki(),
      [{ name: 'wave', duration: 1 }, { name: 'idle' }],
      10,
    )
    expect(short.actions[0]).toMatchObject({ to: 2, loops: 1 })
  })

  it('the same action named twice keeps looping with no intro or exit between', () => {
    const t = buildSpriteTimeline(
      nikki(),
      [{ name: 'talk', duration: 3 }, { name: 'talk', duration: 3 }, { name: 'idle' }],
      12,
    )
    expect(t.actions.map((a) => [a.name, a.from, a.to, a.loops])).toEqual([
      ['talk', 0, 3.3, 1], // intro 0.3 + one loop, no exit (next is talk too)
      ['talk', 3.3, 6.6, 1], // no intro (same as before), one loop, exit 0.3 (next differs)
      ['idle', 6.6, 12, 2],
    ])
    expect(t.segments.slice(0, 4).map((s) => `${s.action}:${s.kind}`)).toEqual([
      'talk:intro',
      'talk:loop',
      'talk:loop',
      'talk:exit',
    ])
  })

  it('an action list that overruns the element is cut and the cut action is marked', () => {
    const t = buildSpriteTimeline(nikki(), [{ name: 'wave', duration: 5 }, { name: 'talk' }], 3)
    expect(t.actions).toEqual([{ name: 'wave', from: 0, to: 3, loops: 4, truncated: true }])
    expect(t.segments.at(-1)).toEqual({
      action: 'wave',
      kind: 'loop',
      from: 2.8,
      to: 3,
      videoFrom: 8,
    })
  })

  it('an action without a loop loops over its whole range', () => {
    const r = parseCharacterInfo({
      name: 'x',
      fps: 30,
      size: { width: 10, height: 10 },
      actions: { nod: { start: 2, end: 3 } },
    })
    if (!r.ok) throw new Error(r.errors.join())
    const t = buildSpriteTimeline(r.info, [{ name: 'nod' }], 2.5)
    expect(t.segments).toEqual([
      { action: 'nod', kind: 'loop', from: 0, to: 1, videoFrom: 2 },
      { action: 'nod', kind: 'loop', from: 1, to: 2, videoFrom: 2 },
      { action: 'nod', kind: 'loop', from: 2, to: 2.5, videoFrom: 2 },
    ])
  })

  it('an unknown action names the nearest one and the list index', () => {
    expect(() => buildSpriteTimeline(nikki(), [{ name: 'idle' }, { name: 'wav' }], 5)).toThrow(
      /action for character "nikki" "wav" unknown; did you mean "wave"\?/,
    )
    try {
      buildSpriteTimeline(nikki(), [{ name: 'idle' }, { name: 'wav' }], 5, { path: ['actions'] })
    } catch (e) {
      expect(e).toBeInstanceOf(CharacterError)
      expect((e as CharacterError).path).toEqual(['actions', 1, 'name'])
    }
  })

  it('one pass of each action is the auto duration', () => {
    expect(onePassDuration(nikki(), [{ name: 'wave' }, { name: 'talk' }])).toBe(5.6)
    expect(onePassDuration(nikki(), [{ name: 'wave', duration: 3 }, { name: 'talk' }])).toBe(6.6)
    expect(onePassDuration(nikki(), [])).toBe(4)
  })
})

describe('spriteFrameAt: the video frame for an element time', () => {
  it('lands mid-frame on the character grid and follows the segment video offsets', () => {
    const t = buildSpriteTimeline(nikki(), [{ name: 'wave' }, { name: 'talk' }], 10)
    expect(spriteFrameAt(t, 0)).toEqual({
      action: 'wave',
      kind: 'intro',
      frame: 228,
      videoTime: 228.5 / 30,
    })
    // Last frame of the wave loop, then the first frame of the exit.
    expect(spriteFrameAt(t, 1.6 - FRAME)).toMatchObject({ kind: 'loop', frame: 275 })
    expect(spriteFrameAt(t, 1.6)).toMatchObject({ kind: 'exit', frame: 276 })
    // Mid-frame times (a 60 fps project) show the frame that is on, never the next one.
    expect(spriteFrameAt(t, 1.6 - FRAME / 2)).toMatchObject({ frame: 275 })
    expect(spriteFrameAt(t, 1.6 + FRAME / 2)).toMatchObject({ frame: 276 })
  })

  it('at a loop wrap the frame after the last loop frame is the first loop frame again', () => {
    const t = buildSpriteTimeline(nikki(), [{ name: 'talk' }], 20)
    // talk loop 4.3..7.3 = frames 129..218, intro 0.3 s = 9 frames.
    const wrapAt = 0.3 + 3 // end of the first loop pass in element time
    expect(spriteFrameAt(t, wrapAt - FRAME)).toMatchObject({ frame: 218 })
    expect(spriteFrameAt(t, wrapAt)).toMatchObject({ frame: 129 })
    expect(spriteFrameAt(t, 0.3)).toMatchObject({ frame: 129 })
    expect(spriteFrameAt(t, wrapAt)!.frame).toBe(spriteFrameAt(t, 0.3)!.frame)
  })

  it('holds the last frame past the end and clamps negative time to the start', () => {
    const t = buildSpriteTimeline(nikki(), [{ name: 'idle' }], 2)
    expect(spriteFrameAt(t, -1)).toMatchObject({ frame: 0 })
    expect(spriteFrameAt(t, 99)).toMatchObject({ frame: 59 })
    expect(spriteFrameAt({ ...t, segments: [] }, 0)).toBeNull()
  })
})

describe('character2d in a scene', () => {
  const info = loadInfo('nikki-shaped') as CharacterInfoT
  const asset = (meta: Partial<CharacterInfoT> = info) => ({
    id: 'nikki',
    kind: 'character2d' as const,
    src: 'assets://characters/nikki',
    meta: {
      width: meta.size?.width,
      height: meta.size?.height,
      fps: meta.fps,
      actions: meta.actions,
      ...(meta.facing ? { facing: meta.facing } : {}),
      ...(meta.groundY !== undefined ? { groundY: meta.groundY } : {}),
      ...(meta.seatY !== undefined ? { seatY: meta.seatY } : {}),
      ...(meta.tint ? { tint: meta.tint } : {}),
    },
  })
  const scene = (
    actions: Array<{ name: string; duration?: number | 'auto' }>,
    extra: Record<string, unknown> = {},
    meta?: Partial<CharacterInfoT>,
  ): SceneInput =>
    ({
      version: 1,
      assets: [asset(meta)],
      scenes: [
        {
          id: 's1',
          duration: 'auto',
          elements: [
            {
              id: 'c1',
              type: 'character2d',
              asset: 'nikki',
              actions,
              timeline: { start: 0 },
              placement: { slot: 'character-left' },
              ...extra,
            },
          ],
        },
      ],
    }) as SceneInput

  it('an action the asset does not have is a validation error naming the nearest', () => {
    const r = parseScene(scene([{ name: 'idle' }, { name: 'wav' }]))
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.errors).toEqual([
      'scenes[0].elements[0].actions[1].name: action of "nikki" "wav" unknown; did you mean "wave"? Valid: idle, talk, wave, point, sit, walk-across, karate.',
    ])
  })

  it('an element with no duration lasts one pass of its actions and carries its sprite timeline', () => {
    const r = resolveScene(validateScene(scene([{ name: 'wave' }, { name: 'talk' }])))
    const c1 = r.scenes[0]!.elements[0]!
    expect(c1.end).toBe(5.6)
    expect(r.duration).toBe(5.6)
    expect(c1.sprite?.actions.map((a) => a.name)).toEqual(['wave', 'talk'])
    expect(c1.sprite?.duration).toBe(5.6)
    expect(c1.fit).toBe('contain')
  })

  it('tint resolves to the brand colour by default, or the colour given, only when the asset has a mask', () => {
    const r = resolveScene(validateScene(scene([{ name: 'idle' }], {}, info)))
    expect(r.scenes[0]!.elements[0]!.tint).toBe('#1F6FEB')
    const given = resolveScene(validateScene(scene([{ name: 'idle' }], { tint: 'coral' })))
    expect(given.scenes[0]!.elements[0]!.tint).toBe('#FF7F50')
    const noMask: Partial<CharacterInfoT> = { ...info }
    delete noMask.tint
    const vendor = resolveScene(validateScene(scene([{ name: 'idle' }], { tint: 'coral' }, noMask)))
    expect(vendor.scenes[0]!.elements[0]!.tint).toBeUndefined()
    expect(vendor.scenes[0]!.elements[0]!.sprite).toBeDefined()
  })

  it('a bad tint colour is a validation error', () => {
    const r = parseScene(scene([{ name: 'idle' }], { tint: 'blu' }))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors[0]).toMatch(/scenes\[0\]\.elements\[0\]\.tint: colour "blu" unknown/)
  })
})

describe('character placement (WP 2.2)', () => {
  const info = loadInfo('nikki-shaped') as CharacterInfoT
  const place = (
    slot: 'character-left' | 'character-right',
    extra: Record<string, unknown> = {},
    meta: Partial<CharacterInfoT> = info,
  ): SceneInput =>
    ({
      version: 1,
      assets: [
        {
          id: 'nikki',
          kind: 'character2d',
          src: 'assets://characters/nikki',
          meta: {
            width: meta.size?.width,
            height: meta.size?.height,
            fps: meta.fps,
            actions: meta.actions,
            ...(meta.facing ? { facing: meta.facing } : {}),
            ...(meta.groundY !== undefined ? { groundY: meta.groundY } : {}),
          },
        },
      ],
      scenes: [
        {
          id: 's1',
          duration: 4,
          elements: [
            {
              id: 'c1',
              type: 'character2d',
              asset: 'nikki',
              actions: [{ name: 'idle' }],
              timeline: { start: 0, duration: 'until end' },
              placement: { slot },
              ...extra,
            },
          ],
        },
      ],
    }) as SceneInput
  const first = (s: SceneInput) => resolveScene(validateScene(s)).scenes[0]!.elements[0]!
  const plain: Partial<CharacterInfoT> = { fps: info.fps, size: info.size, actions: info.actions }

  it('a character facing right is mirrored in character-right; `mirror` flips that', () => {
    expect(first(place('character-left')).mirror).toBe(false)
    expect(first(place('character-right')).mirror).toBe(true)
    expect(first(place('character-right', { mirror: true })).mirror).toBe(false)
    expect(first(place('character-left', { mirror: true })).mirror).toBe(true)
  })

  it('a vendor-shaped asset (no facing) is only mirrored when asked', () => {
    expect(first(place('character-right', {}, plain)).mirror).toBe(false)
    expect(first(place('character-right', { mirror: true }, plain)).mirror).toBe(true)
  })

  it('groundY lands the ground line on the slot bottom; without it the source bottom does', () => {
    const r = resolveScene(validateScene(place('character-left')))
    const c1 = r.scenes[0]!.elements[0]!
    const slot = r.slots['character-left']
    const ground = c1.box.y + c1.box.h * (info.groundY! / info.size.height)
    expect(ground).toBeCloseTo(slot.y + slot.h, 0)
    expect(c1.box.y + c1.box.h).toBeGreaterThan(slot.y + slot.h)
    const v = first(place('character-left', {}, plain))
    expect(v.box.y + v.box.h).toBeCloseTo(slot.y + slot.h, 3)
  })
})

describe('the character file by drawn size (WP 2.5)', () => {
  const variants = [
    { src: 'c/low.webm', width: 540, height: 540 },
    { src: 'c/high.webm', width: 2160, height: 2160 },
    { src: 'c/mid.webm', width: 1080, height: 1080 },
  ]
  const asset = { src: 'c/high.webm', meta: { width: 2160, height: 2160, variants } }

  it('takes the smallest size at least the drawn width, else the largest', () => {
    expect(pickCharacterFile(asset, 672).src).toBe('c/mid.webm')
    expect(pickCharacterFile(asset, 298).src).toBe('c/low.webm')
    expect(pickCharacterFile(asset, 540).src).toBe('c/low.webm')
    expect(pickCharacterFile(asset, 1080.4).src).toBe('c/mid.webm')
    expect(pickCharacterFile(asset, 1200).src).toBe('c/high.webm')
    expect(pickCharacterFile(asset, 4000).src).toBe('c/high.webm')
    // Without variants the asset's own file is the only choice.
    expect(pickCharacterFile({ src: 'v.webm', meta: { width: 2160, height: 2160 } }, 300)).toEqual({
      src: 'v.webm',
      width: 2160,
      height: 2160,
    })
  })

  it('the resolver picks mid for a 1080p frame and low for a 480p draft', () => {
    const info = loadInfo('nikki-shaped') as CharacterInfoT
    const scene = (width: number, height: number): SceneInput =>
      ({
        version: 1,
        settings: { aspect: '16:9', width, height },
        assets: [
          {
            id: 'nikki',
            kind: 'character2d',
            src: 'c/high.webm',
            meta: { width: 2160, height: 2160, fps: 30, actions: info.actions, variants },
          },
        ],
        scenes: [
          {
            id: 's1',
            duration: 4,
            elements: [
              {
                id: 'c1',
                type: 'character2d',
                asset: 'nikki',
                actions: [{ name: 'idle' }],
                timeline: { start: 0, duration: 'until end' },
                placement: { slot: 'character-left' },
              },
            ],
          },
        ],
      }) as SceneInput
    const at = (w: number, h: number) =>
      resolveScene(validateScene(scene(w, h))).scenes[0]!.elements[0]!
    expect(at(1920, 1080).box.w).toBe(672)
    expect(at(1920, 1080).characterFile).toEqual({ src: 'c/mid.webm', width: 1080, height: 1080 })
    expect(at(854, 480).characterFile?.src).toBe('c/low.webm')
    expect(at(3840, 2160).characterFile?.src).toBe('c/high.webm')
  })
})
