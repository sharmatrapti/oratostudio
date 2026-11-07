// WP 2.6, unit half (no ffmpeg): puppet.svg is read into parts, pivots, nesting and shapes with
// field-named refusals; keys interpolate with easing and the home pose is keyed at every action's
// ends; a spring part lags in the middle of an action and rests at its ends; the posed SVG
// rasterises deterministically (goldens), the mask pass is white on the jacket only and a hand
// in front of it cuts the mask; a mirrored still puts the nose on the other side; and
// renderPuppet writes every frame of every action, scaled, with actions.yaml scaled beside them.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import { parse as parseYaml } from 'yaml'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  ACTIONS,
  COLOURS,
  FRAME_COUNT,
  makePuppetSource,
  PUPPET_KEYS,
  PUPPET_SVG,
  SIZE,
} from './fixture-puppet.ts'
import { ease, parsePuppetKeys, posesForAction, valueAt } from './keys.ts'
import { parsePuppet, poseSvg, PuppetError, worldPivot, HOME, type Pose } from './puppet-svg.ts'
import { rasterise, renderPuppet } from './render-puppet.ts'

const UPDATE = process.env.UPDATE_GOLDEN === '1'
const goldenDir = join(import.meta.dirname, '..', '..', 'fixtures', 'golden')

const doc = parsePuppet(PUPPET_SVG)
const keys = parsePuppetKeys(parseYaml(PUPPET_KEYS))
const action = (name: keyof typeof ACTIONS) => ({ name, frames: ACTIONS[name].frames })
const home: Pose = { parts: new Map(), shapes: new Map() }

let tmp: string
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'oratostudio-puppet-'))
})
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true })
})

function png(buf: Buffer): PNG {
  return PNG.sync.read(buf)
}

function hex(c: string): [number, number, number] {
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]
}

function pixel(p: PNG, x: number, y: number): [number, number, number, number] {
  const i = (y * p.width + x) * 4
  return [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!, p.data[i + 3]!]
}

function expectColour(p: PNG, x: number, y: number, colour: string, alpha = 255) {
  const [r, g, b, a] = pixel(p, x, y)
  const [er, eg, eb] = hex(colour)
  expect(
    Math.abs(r - er) + Math.abs(g - eg) + Math.abs(b - eb),
    `rgb at ${x},${y}`,
  ).toBeLessThanOrEqual(6)
  expect(a, `alpha at ${x},${y}`).toBe(alpha)
}

function golden(name: string, buf: Buffer) {
  const file = join(goldenDir, `${name}.png`)
  if (UPDATE || !existsSync(file)) {
    writeFileSync(file, buf)
    return
  }
  const want = png(readFileSync(file))
  const got = png(buf)
  expect([got.width, got.height]).toEqual([want.width, want.height])
  const diff = pixelmatch(got.data, want.data, undefined, got.width, got.height, { threshold: 0.1 })
  expect(diff, `${name} differs from its golden in ${diff} px`).toBeLessThanOrEqual(4)
}

describe('puppet.svg', () => {
  it('reads parts with pivots, parents, tint and shapes in document order', () => {
    expect(doc.width).toBe(SIZE)
    expect(doc.order).toEqual(['body', 'jacket', 'arm', 'hand', 'head', 'curl', 'eyes', 'mouth'])
    expect(doc.parts.get('hand')).toMatchObject({
      pivot: { x: 138, y: 136 },
      parent: 'arm',
      tint: false,
    })
    expect(doc.parts.get('jacket')).toMatchObject({ parent: 'body', tint: true })
    expect(doc.parts.get('mouth')!.shapes).toEqual(['smile', 'open'])
    expect(doc.parts.get('body')!.parent).toBeNull()
  })

  it('refuses a part without a pivot, a transform over a part, a style attribute and a stray shape', () => {
    const svg = (body: string) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">${body}</svg>`
    expect(() => parsePuppet(svg('<g id="part:a"><rect/></g>'))).toThrow(/part:a: needs data-pivot/)
    expect(() =>
      parsePuppet(svg('<g transform="translate(1 1)"><g id="part:a" data-pivot="1 1"/></g>')),
    ).toThrow(/part:a: it or an enclosing <g> carries a transform/)
    expect(() =>
      parsePuppet(svg('<g id="part:a" data-pivot="1 1"><rect style="fill:red"/></g>')),
    ).toThrow(/<rect> has a style attribute/)
    expect(() => parsePuppet(svg('<g id="part:a" data-pivot="1 1"/><g id="shape:a:x"/>'))).toThrow(
      /shape:a:x: must sit inside part:a/,
    )
    expect(() => parsePuppet(svg('<rect/>'))).toThrow(/no parts/)
  })

  it('poses a part about its pivot and hides the shapes not chosen', () => {
    const pose: Pose = {
      parts: new Map([['arm', { ...HOME, rotate: -90 }]]),
      shapes: new Map([['mouth', 'open']]),
    }
    const out = poseSvg(doc, pose)
    expect(out).toContain(
      '<g id="part:arm" data-pivot="138 100" transform="translate(0 0) translate(138 100) rotate(-90) scale(1 1) translate(-138 -100)">',
    )
    expect(out).toMatch(/id="shape:mouth:smile" display="none"/)
    expect(out).not.toMatch(/id="shape:mouth:open" display="none"/)
    expect(out).toMatch(/id="shape:eyes:closed" display="none"/)
    expect(out).not.toMatch(/id="shape:eyes:open" display="none"/)
  })

  it('places a nested pivot through its parents', () => {
    const w = worldPivot(doc, home, 'hand')
    expect(w).toEqual({ x: 138, y: 136 })
    const up = worldPivot(
      doc,
      { parts: new Map([['arm', { ...HOME, rotate: -90 }]]), shapes: new Map() },
      'hand',
    )
    // The hand pivot sits 36 px below the arm pivot; a quarter turn counter-clockwise puts it 36 px to the right.
    expect(up.x).toBeCloseTo(138 + 36, 6)
    expect(up.y).toBeCloseTo(100, 6)
  })
})

describe('keys', () => {
  it('eases and interpolates between keys, holding beyond the last', () => {
    expect(ease('linear', 0.25)).toBe(0.25)
    expect(ease('in', 0.5)).toBe(0.25)
    expect(ease('out', 0.5)).toBe(0.75)
    expect(ease('in-out', 0.5)).toBe(0.5)
    const track = [
      { at: 0, value: 0, ease: 'linear' as const },
      { at: 10, value: 20, ease: 'linear' as const },
      { at: 20, value: 0, ease: 'in' as const },
    ]
    expect(valueAt(track, 5)).toBe(10)
    expect(valueAt(track, 15)).toBe(15)
    expect(valueAt(track, 30)).toBe(0)
  })

  it('keys the home pose at both ends itself and refuses a key that says otherwise', () => {
    const poses = posesForAction(doc, keys, action('wave'))
    expect(poses.size).toBe(30)
    expect(poses.get(101)!.parts.get('arm')).toEqual(HOME)
    expect(poses.get(130)!.parts.get('arm')).toEqual(HOME)
    expect(poses.get(117)!.parts.get('arm')!.rotate).toBe(-150)
    expect(poses.get(117)!.parts.get('hand')!.rotate).toBe(25)
    const bad = parsePuppetKeys({
      actions: { wave: { keys: [{ at: 101, part: 'arm', rotate: 5 }] } },
    })
    expect(() => posesForAction(doc, bad, action('wave'))).toThrow(
      /actions\.wave\.keys: arm\.rotate at frame 101 is 5; the first frame must be the home pose \(0\)/,
    )
  })

  it('names the field and the nearest name for a wrong part, shape, frame or action', () => {
    const k = (keys: object[]) => parsePuppetKeys({ actions: { wave: { keys } } })
    expect(() =>
      posesForAction(doc, k([{ at: 110, part: 'arms', rotate: 1 }]), action('wave')),
    ).toThrow(/actions\.wave\.keys\[0\]: no part "arms"; nearest is "arm"/)
    expect(() =>
      posesForAction(doc, k([{ at: 700, part: 'arm', rotate: 1 }]), action('wave')),
    ).toThrow(/keys\[0\]: at 700 is outside frames 101\.\.130 of wave/)
    expect(() => posesForAction(doc, k([{ at: 110, part: 'arm' }]), action('wave'))).toThrow(
      /needs at least one of/,
    )
    const s = parsePuppetKeys({
      actions: { talk: { shapes: [{ at: 210, part: 'mouth', shape: 'opne' }] } },
    })
    expect(() => posesForAction(doc, s, action('talk'))).toThrow(
      /shapes\[0\]: part:mouth has no shape "opne"; nearest is "open"/,
    )
    const last = parsePuppetKeys({
      actions: { talk: { shapes: [{ at: 240, part: 'mouth', shape: 'open' }] } },
    })
    expect(() => posesForAction(doc, last, action('talk'))).toThrow(
      /the last frame must show the default shape "smile"/,
    )
    expect(() => posesForAction(doc, keys, { name: 'wav', frames: [1, 2] })).toThrow(
      /no entry for action "wav"; nearest is "wave"/,
    )
    expect(() =>
      parsePuppetKeys({ actions: { wave: { keys: [{ at: 1, part: 'arm', spin: 2 }] } } }),
    ).toThrow(/actions\.wave\.keys\.\[0\]: Unrecognized key/)
  })

  it('steps shapes and shows the default at the last frame', () => {
    const poses = posesForAction(doc, keys, action('talk'))
    expect(poses.get(201)!.shapes.get('mouth')).toBe('smile')
    expect(poses.get(207)!.shapes.get('mouth')).toBe('open')
    expect(poses.get(210)!.shapes.get('mouth')).toBe('smile')
    expect(poses.get(240)!.shapes.get('mouth')).toBe('smile')
  })

  it('lags a spring part in the middle of an action and rests it at both ends', () => {
    const poses = posesForAction(doc, keys, action('idle'))
    const rot = (f: number) => poses.get(f)!.parts.get('curl')?.rotate ?? 0
    expect(rot(1)).toBe(0)
    expect(rot(24)).toBe(0)
    const mid = [8, 10, 12, 14, 16].map(rot)
    expect(Math.max(...mid.map(Math.abs))).toBeGreaterThan(1)
    // The body moves right over frames 1..12, so the curl trails to the left (a negative turn).
    expect(rot(8)).toBeLessThan(0)
  })
})

describe('raster', () => {
  it('draws the home pose with the jacket over the torso and matches its golden', () => {
    const buf = rasterise(poseSvg(doc, home))
    const p = png(buf)
    expect([p.width, p.height]).toEqual([SIZE, SIZE])
    expectColour(p, 108, 120, COLOURS.jacket)
    expectColour(p, 108, 150, COLOURS.body)
    expectColour(p, 138, 142, COLOURS.skin)
    expectColour(p, 132, 60, COLOURS.nose)
    expect(pixel(p, 10, 10)[3]).toBe(0)
    golden('puppet-home', buf)
  })

  it('renders the same bytes for every action at its first and last frame', () => {
    const first = rasterise(poseSvg(doc, home))
    for (const name of Object.keys(ACTIONS) as (keyof typeof ACTIONS)[]) {
      const poses = posesForAction(doc, keys, action(name))
      for (const f of ACTIONS[name].frames) {
        expect(rasterise(poseSvg(doc, poses.get(f)!)).equals(first), `${name} frame ${f}`).toBe(
          true,
        )
      }
    }
  })

  it('moves the arm up in the wave and matches the golden', () => {
    const pose = posesForAction(doc, keys, action('wave')).get(117)!
    const buf = rasterise(poseSvg(doc, pose))
    const p = png(buf)
    expect(pixel(p, 138, 142)[3]).toBe(0)
    const hand = worldPivot(doc, pose, 'hand')
    expect(hand.y).toBeLessThan(100)
    golden('puppet-wave-117', buf)
  })

  it('masks white on the jacket only, opaque everywhere, and a hand in front cuts it', () => {
    const m = png(rasterise(poseSvg(doc, home, { layer: 'mask' })))
    expectColour(m, 108, 120, '#ffffff')
    expectColour(m, 108, 150, '#000000')
    expectColour(m, 10, 10, '#000000')
    expectColour(m, 108, 60, '#000000')
    for (let i = 3; i < m.data.length; i += 4)
      if (m.data[i] !== 255) throw new Error(`alpha ${m.data[i]} at ${i / 4}`)
    const talk = posesForAction(doc, keys, action('talk')).get(220)!
    const b = png(rasterise(poseSvg(doc, talk)))
    expectColour(b, 108, 112, COLOURS.skin)
    const cut = rasterise(poseSvg(doc, talk, { layer: 'mask' }))
    expectColour(png(cut), 108, 112, '#000000')
    expectColour(png(cut), 86, 100, '#ffffff')
    golden('puppet-talk-220-mask', cut)
  })

  it('mirrors a still so the nose is on the other side', () => {
    const p = png(rasterise(poseSvg(doc, home, { mirror: true })))
    expectColour(p, SIZE - 132, 60, COLOURS.nose)
    expectColour(p, 132, 60, COLOURS.skin)
  })
})

describe('renderPuppet', () => {
  it('writes every frame of every action in both layers, scaled, with actions.yaml scaled beside them', () => {
    const src = makePuppetSource(join(tmp, 'src'))
    const out = join(tmp, 'small')
    const r = renderPuppet(src, { out, size: 108 })
    expect(r.frames).toBe(FRAME_COUNT)
    expect(r.files).toBe(FRAME_COUNT * 2)
    expect(r.layers).toEqual(['beauty', 'mask'])
    expect(readdirSync(join(out, 'render', 'beauty', 'wave'))).toHaveLength(30)
    expect(readdirSync(join(out, 'render', 'mask', 'talk'))).toHaveLength(40)
    const f = png(readFileSync(join(out, 'render', 'beauty', 'idle', '0001.png')))
    expect([f.width, f.height]).toEqual([108, 108])
    const yaml = readFileSync(join(out, 'actions.yaml'), 'utf8')
    expect(yaml).toMatch(/^size: 108 /m)
    expect(yaml).toMatch(/^seatY: 75 /m)
    expect(existsSync(join(out, 'LICENSE'))).toBe(true)
  })

  it('renders one still, mirrored on request, and refuses a size into the source folder', () => {
    const src = join(tmp, 'src')
    const r = renderPuppet(src, {
      out: join(tmp, 'stills'),
      still: { action: 'wave', frame: 117 },
      mirror: true,
    })
    expect(r.stills.map((s) => s.replace(/\\/g, '/'))).toEqual([
      join(tmp, 'stills', 'stills', 'wave-0117-mirror.png').replace(/\\/g, '/'),
      join(tmp, 'stills', 'stills', 'wave-0117-mirror.mask.png').replace(/\\/g, '/'),
    ])
    expect(() => renderPuppet(src, { size: 108 })).toThrow(PuppetError)
    expect(() => renderPuppet(src, { only: ['wav'] })).toThrow(
      /--only wav: no such action.*nearest is "wave"/,
    )
    expect(() => renderPuppet(src, { still: { action: 'wave', frame: 5 } })).toThrow(
      /wave runs frames 101\.\.130/,
    )
    expect(renderPuppet(src, { check: true }).files).toBe(0)
  })
})
