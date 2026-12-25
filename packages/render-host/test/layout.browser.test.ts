// WP 1.4 proof (browser half): the table mock and the page's measureText agree on the line count
// for every fixture string at the sizes the fitter tries; text drawn by the page sits on the
// resolver's box; a golden frame of the guides overlay; the ten edits leave zero linter issues
// with page measurement too. Resolve timings are recorded in docs/04.
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import {
  addElement,
  lintScene,
  moveTo,
  patchElement,
  removeElement,
  resize,
  resolveScene,
  setSettings,
  stack,
  tableMeasure,
  uniqueIssues,
  validateScene,
  type MeasureSpec,
  type Scene,
} from '@oratostudio/scene-schema'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { measureInPage, resolveAtSizeWithPage, resolveWithPage } from '../src/measure.js'
import { openSession, type RenderSession } from '../src/session.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const fixtures = join(repoRoot, 'fixtures')
const goldenDir = join(fixtures, 'golden')
const outDir = join(fixtures, 'out', 'golden')
const UPDATE = process.env.UPDATE_GOLDEN === '1'
const PIXEL_THRESHOLD = 0.1
const MAX_DIFF_RATIO = 0.002

let session: RenderSession

function loadScene(name: string): Scene {
  return validateScene(JSON.parse(readFileSync(join(fixtures, 'scenes', name), 'utf8')))
}

/** Every valid fixture scene. */
function fixtureScenes(): [string, Scene][] {
  return readdirSync(join(fixtures, 'scenes'))
    .filter(
      (f) => f.endsWith('.json') && !f.startsWith('invalid-') && !f.endsWith('.resolved.json'),
    )
    .map((f) => [f, loadScene(f)])
}

/** The measure specs the fitter asks for when resolving `scene` with the mock. */
function specsOf(scene: Scene): MeasureSpec[] {
  const specs: MeasureSpec[] = []
  resolveScene(scene, {
    measure: (s) => {
      specs.push(s)
      return tableMeasure(s)
    },
  })
  return specs
}

const ASPECTS = ['16:9', '9:16', '1:1'] as const

const EXTRA_STRINGS = [
  'Welcome to Oratostudio',
  'You say the scene, and the video is made.',
  'A much longer subtitle that will need to wrap across more than one line of the slot',
  'Words rise one by one',
  'Your Name',
  'Quarterly results: revenue up 24%, costs down 3%',
  'Ünïcödé, “quotes” and — dashes…',
]

beforeAll(async () => {
  execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
  mkdirSync(outDir, { recursive: true })
  mkdirSync(goldenDir, { recursive: true })
  session = await openSession({ projectDir: fixtures })
})

afterAll(async () => {
  await session?.close()
})

describe('the table mock agrees with the page (spec 5.1)', () => {
  it('same line count for every fixture string at every size the fitter tries', async () => {
    const specs: MeasureSpec[] = []
    for (const [, scene] of fixtureScenes()) {
      for (const aspect of ASPECTS) specs.push(...specsOf(setSettings(scene, { aspect })))
    }
    for (const text of EXTRA_STRINGS) {
      for (const [fontSize, weight, maxWidth] of [
        [96, 700, 1555],
        [56, 500, 1555],
        [56, 500, 700],
        [40, 400, 420],
        [171, 700, 820],
      ] as const) {
        specs.push({ text, font: 'Inter', fontSize, weight, maxWidth, lineHeight: 1.2 })
      }
    }
    const unique = [...new Map(specs.map((s) => [JSON.stringify(s), s])).values()]
    const page = await measureInPage(session, unique)
    const rows = unique.map((s, i) => {
      const mock = tableMeasure(s)
      return { s, mock, page: page[i]! }
    })
    const mismatched = rows.filter((r) => r.mock.lines !== r.page.lines)
    for (const r of mismatched) {
      console.log(
        'line count differs:',
        JSON.stringify(r.s),
        'mock',
        r.mock.lines,
        'page',
        r.page.lines,
      )
    }
    expect(mismatched).toEqual([])
    // Heights follow the same Fabric formula; widths differ only by kerning.
    let worstWidth = 0
    for (const r of rows) {
      expect(Math.abs(r.mock.height - r.page.height)).toBeLessThan(0.01)
      if (r.page.width > 0)
        worstWidth = Math.max(worstWidth, Math.abs(r.mock.width / r.page.width - 1))
    }
    const line = `mock vs page: ${rows.length} specs, line counts equal, widest width difference ${(worstWidth * 100).toFixed(2)}%`
    console.log(line)
    writeFileSync(join(outDir, 'layout-measure.txt'), line + '\n')
    expect(worstWidth).toBeLessThan(0.03)
  })
})

describe('drawn text sits on the resolved box', () => {
  it('every text object top and height equal its resolved box (page-measured)', async () => {
    for (const aspect of ASPECTS) {
      const scene = setSettings(loadScene('ten-edits-start.json'), { aspect })
      const { resolved } = await resolveWithPage(session, scene)
      await session.load(resolved, { force: true })
      const boxes = await session.page.evaluate(async () => {
        await window.renderer.seek(1)
        return (
          window as unknown as {
            __graph: {
              visibleBoxes(): { id: string; x: number; y: number; w: number; h: number }[]
            }
          }
        ).__graph.visibleBoxes()
      })
      for (const el of resolved.scenes[0]!.elements.filter((e) => e.type === 'text')) {
        const drawn = boxes.find((b) => b.id === el.id)!
        // Text has strokeWidth 0, so the object box is exactly the resolver's.
        expect(Math.abs(drawn.y - el.box.y), `${aspect} ${el.id} top`).toBeLessThan(0.01)
        expect(Math.abs(drawn.h - el.box.h), `${aspect} ${el.id} height`).toBeLessThan(0.01)
      }
    }
  })
})

describe('text background panel (WP 2.13)', () => {
  /** Black page, a white panel with black text at 1080p; the drawn frame as pixels. */
  async function panelFrame(t: number, extra: object = {}, radius = 40) {
    const scene = validateScene({
      version: 1,
      settings: { aspect: '16:9', background: '#000000' },
      scenes: [
        {
          id: 's1',
          duration: 3,
          elements: [
            {
              id: 'm',
              type: 'text',
              text: 'Make her jacket orange',
              role: 'subtitle',
              color: '#000000',
              background: { color: '#ffffff', padding: 40, radius },
              timeline: { start: 0, duration: 'until end' },
              placement: { slot: 'split-left' },
              ...extra,
            },
          ],
        },
      ],
    })
    const { resolved } = await resolveWithPage(session, scene)
    await session.load(resolved, { force: true })
    const b64 = await session.page.evaluate(async (time) => {
      await window.renderer.seek(time)
      return window.renderer.captureBase64()
    }, t)
    const png = PNG.sync.read(Buffer.from(b64, 'base64'))
    const box = resolved.scenes[0]!.elements[0]!.box
    const lum = (x: number, y: number) => png.data[(Math.round(y) * png.width + Math.round(x)) * 4]!
    return { png, box, lum }
  }

  it('fills its box, rounds the corners and keeps the words inside the padding', async () => {
    const { png, box, lum } = await panelFrame(1)
    const [x1, y1] = [box.x + box.w, box.y + box.h]
    // White just inside each edge, black just outside, black at the cut corners.
    expect(lum(box.x + box.w / 2, box.y + 4)).toBe(255)
    expect(lum(box.x + 4, box.y + box.h / 2)).toBe(255)
    expect(lum(x1 - 4, box.y + box.h / 2)).toBe(255)
    expect(lum(box.x - 3, box.y + box.h / 2)).toBe(0)
    expect(lum(x1 + 3, box.y + box.h / 2)).toBe(0)
    for (const [x, y] of [
      [box.x + 3, box.y + 3],
      [x1 - 4, box.y + 3],
      [box.x + 3, y1 - 4],
      [x1 - 4, y1 - 4],
    ] as const) {
      expect(lum(x, y)).toBe(0)
    }
    // Every dark pixel of the panel's middle band is a letter, 40 px or more from the sides.
    let [min, max] = [Infinity, -Infinity]
    for (let y = Math.ceil(box.y + 42); y < y1 - 42; y++) {
      for (let x = Math.ceil(box.x + 3); x < x1 - 3; x++) {
        if (png.data[(y * png.width + x) * 4]! < 100) {
          min = Math.min(min, x)
          max = Math.max(max, x)
        }
      }
    }
    expect(min).toBeGreaterThanOrEqual(box.x + 39)
    expect(max).toBeLessThanOrEqual(x1 - 39)
    // The words are centred in the panel.
    expect(Math.abs(min - box.x - (x1 - max))).toBeLessThan(8)
  })

  it('at rest a split text looks the same as a whole one, over the same panel', async () => {
    const whole = await panelFrame(2)
    const split = await panelFrame(2, {
      animations: [{ type: 'in', preset: 'slide-top', split: { by: 'word', stagger: 0.08 } }],
    })
    const { width, height } = whole.png
    const diff = pixelmatch(whole.png.data, split.png.data, undefined, width, height, {
      threshold: PIXEL_THRESHOLD,
    })
    expect(diff / (width * height)).toBeLessThan(MAX_DIFF_RATIO)
  })

  it('grows with its words when it scales in: the panel is never drawn alone at full size', async () => {
    const early = await panelFrame(0.12, { animations: [{ type: 'in', preset: 'scale-up' }] })
    expect(early.lum(early.box.x + 4, early.box.y + early.box.h / 2)).toBe(0)
  })
})

describe('guides overlay', () => {
  it('matches its golden frame', async () => {
    const scene = loadScene('ten-edits-start.json')
    const { resolved } = await resolveAtSizeWithPage(session, scene, 960, 540)
    await session.load(resolved, { force: true })
    const b64 = await session.page.evaluate(async () => {
      await window.renderer.seek(1)
      window.renderer.overlay({ highlight: ['logo'] })
      return window.renderer.captureBase64()
    })
    const png = PNG.sync.read(Buffer.from(b64, 'base64'))
    const name = 'layout-overlay.png'
    writeFileSync(join(outDir, name), PNG.sync.write(png))
    const goldenFile = join(goldenDir, name)
    if (UPDATE || !existsSync(goldenFile)) {
      writeFileSync(goldenFile, PNG.sync.write(png))
      console.log(`golden written: ${goldenFile}`)
    } else {
      const golden = PNG.sync.read(readFileSync(goldenFile))
      const n = pixelmatch(golden.data, png.data, undefined, png.width, png.height, {
        threshold: PIXEL_THRESHOLD,
      })
      expect(n / (png.width * png.height)).toBeLessThanOrEqual(MAX_DIFF_RATIO)
    }
    // The next seek draws the frame without the guides.
    const clean = await session.page.evaluate(async () => {
      await window.renderer.seek(1)
      return window.renderer.captureBase64()
    })
    expect(clean).not.toBe(b64)
  })
})

describe('the ten edits with page measurement', () => {
  it('leave zero linter issues after every edit; resolve timings recorded', async () => {
    const edits: ((s: Scene) => Scene)[] = [
      (s) => resize(s, 'title', 'larger'),
      (s) => moveTo(s, 'logo', 'corner-tr'),
      (s) => stack(s, 'title', ['subtitle'], 'small'),
      (s) =>
        patchElement(s, 'title', {
          animations: [{ type: 'in', preset: 'slide-top', split: { by: 'word', stagger: 0.08 } }],
        }),
      (s) => patchElement(s, 'subtitle', { timeline: { start: 'with title +0.5' } }),
      (s) => setSettings(removeElement(s, 'bg1'), { background: 'bg' }),
      (s) => resize(s, 'logo', 'smaller'),
      (s) => patchElement(s, 'title', { color: 'brand' }),
      (s) =>
        addElement(s, {
          id: 'name',
          type: 'text',
          text: 'Your Name',
          role: 'subtitle',
          timeline: { start: 0, duration: 'until end' },
          placement: { slot: 'lower-third' },
        }),
      (s) => setSettings(s, { aspect: '9:16' }),
    ]
    let scene = loadScene('ten-edits-start.json')
    const timings: string[] = []
    for (const [i, edit] of [(s: Scene) => s, ...edits].entries()) {
      scene = edit(scene)
      const t0 = performance.now()
      const r = await resolveWithPage(session, scene)
      const ms = performance.now() - t0
      const issues = uniqueIssues(lintScene(r.resolved))
      timings.push(
        `edit ${i}: ${ms.toFixed(1)} ms, ${r.roundTrips} round trips, ${r.measured} measured`,
      )
      expect(issues, `after edit ${i}`).toEqual([])
    }
    // A warm resolve of the final scene: every measurement cached.
    const t0 = performance.now()
    const warm = await resolveWithPage(session, scene)
    timings.push(`warm: ${(performance.now() - t0).toFixed(1)} ms, ${warm.roundTrips} round trips`)
    expect(warm.roundTrips).toBe(0)
    console.log(timings.join('\n'))
    writeFileSync(join(outDir, 'layout-timings.txt'), timings.join('\n') + '\n')
  })
})
