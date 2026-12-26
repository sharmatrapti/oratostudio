// WP 1.6 proof, no browser (spec section 10): every example in every tool description
// executes and leaves a valid scene; every tool with input rejects a malformed call with a
// message containing a nearest value; history undo and redo restore exact snapshots; the
// resources answer. Examples of tools that need Chrome or ffprobe run in
// tools.browser.test.ts and render_video's in tools.e2e.test.ts.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { validateScene } from '@oratostudio/scene-schema'
import { afterEach, describe, expect, it } from 'vitest'
import { description, examples, MockHost, snapshotPath, toolsDir } from '../src/index.js'
import { catalogueDir, connect, makeFixtureProject, type Harness } from './harness.js'

const TOOLS = readdirSync(toolsDir)
  .filter((f) => f.endsWith('.md'))
  .map((f) => f.replace(/\.md$/, ''))
  .sort()

/** Tools whose examples need Chrome or ffprobe; they run in the browser and e2e tests. */
const NEEDS_BROWSER = new Set([
  'render_frame',
  'render_contact_sheet',
  'render_probe',
  'render_video',
  'media_import',
])

let h: Harness | null = null
afterEach(async () => {
  await h?.close()
  h = null
})

async function openFixture(): Promise<{ h: Harness; dir: string }> {
  const dir = makeFixtureProject()
  const harness = await connect(new MockHost(), { charactersDir: catalogueDir(dir) })
  const r = await harness.call('project_open', { path: dir })
  expect(r.ok, r.text).toBe(true)
  h = harness
  return { h: harness, dir }
}

function sceneOnDisk(dir: string) {
  return validateScene(JSON.parse(readFileSync(join(dir, 'scene.json'), 'utf8')))
}

describe('tool descriptions (spec 6.3)', () => {
  it('every registered tool has a description source, and every source a tool', async () => {
    const { h: harness } = await openFixture()
    const { tools } = await harness.client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(TOOLS)
    for (const t of tools) expect(t.description).toBe(description(t.name))
  })

  for (const tool of TOOLS) {
    it(`${tool}: purpose, filled vocabulary, examples for this tool`, () => {
      const text = description(tool)
      expect(text).not.toMatch(/\{\{/)
      expect(text.split('\n')[0]!.length).toBeGreaterThan(20)
      const ex = examples(tool)
      expect(ex.length, `${tool} has examples`).toBeGreaterThanOrEqual(
        tool === 'render_probe' ? 1 : 2,
      )
      for (const e of ex) expect(e.tool).toBe(tool)
    })
  }
})

describe('every description example executes (MockHost)', () => {
  for (const tool of TOOLS.filter((t) => !NEEDS_BROWSER.has(t))) {
    it(`${tool}`, async () => {
      const { h: harness, dir } = await openFixture()
      const cwd = process.cwd()
      if (tool === 'project_open') process.chdir(dir)
      // history examples need an edit to undo.
      if (tool === 'history') await harness.call('element_edit', { id: 'title', size: 'larger' })
      try {
        for (const ex of examples(tool)) {
          const r = await harness.call(ex.tool, ex.args)
          expect(r.ok, `"${ex.says}" -> ${r.text}`).toBe(true)
          const projectDir = (harness.srv.ctx.project?.dir ?? dir) as string
          expect(
            () => sceneOnDisk(projectDir),
            `"${ex.says}" leaves a valid scene.json`,
          ).not.toThrow()
        }
      } finally {
        process.chdir(cwd)
      }
    })
  }
})

/** One malformed call per tool with input, and the nearest value its error must name. */
const MALFORMED: Record<string, [Record<string, unknown>, RegExp]> = {
  project_open: [
    { path: 'nowhere', create: { aspect: '16:10' } },
    /create\.aspect: "16:10" is not an aspect\. Did you mean "16:9"/,
  ],
  project_settings: [{ aspect: '9:61' }, /aspect: "9:61" is not an aspect\. Did you mean "9:16"/],
  scene_add: [
    { transitionIn: { name: 'crosfade', duration: 1 } },
    /transitionIn\.name: "crosfade" is not a transition\. Did you mean "crossfade"/,
  ],
  scene_edit: [
    { id: 's3', duration: 4 },
    /id: "s3" is not a scene of this project\. Did you mean "s1"/,
  ],
  element_add: [
    { element: { type: 'txt', text: 'x' } },
    /element\.type: "txt" is not an element type\. Did you mean "text"/,
  ],
  character_add: [
    { asset: 'niki', actions: ['wave'] },
    /asset: "niki" is not a character\. Did you mean "nikki"\? Characters: synth \(project\), nikki \(catalogue\)/,
  ],
  element_edit: [
    { id: 'titel', size: 'larger' },
    /id: "titel" is not an element of this project\. Did you mean "title"/,
  ],
  element_remove: [
    { id: 'logoo' },
    /id: "logoo" is not an element or audio track of this project\. Did you mean "logo"/,
  ],
  media_import: [
    { path: 'incoming/musik.wav' },
    /path: no file at .*musik\.wav.* Did you mean "music\.wav"/,
  ],
  voice_generate: [
    { text: 'Hello', voice: 'avva' },
    /voice: "avva" is not a voice\. Did you mean "ava"/,
  ],
  layout_report: [
    { scene: 's22' },
    /scene: "s22" is not a scene of this project\. Did you mean "s2"/,
  ],
  render_frame: [{ t: 99 }, /t: 99 is outside the video \(0 to 11 s\)\. Nearest: 10\.967/],
  render_contact_sheet: [{ count: 60 }, /count: 60 is outside 1 to 48\. Nearest: 48/],
  render_video: [
    { quality: 'finale' },
    /quality: "finale" is not a quality\. Did you mean "final"/,
  ],
  history: [{ action: 'undoo' }, /action: "undoo" is not a history action\. Did you mean "undo"/],
}

describe('malformed calls name a nearest value (spec 6.4)', () => {
  it('covers every tool that takes input', () => {
    expect(Object.keys(MALFORMED).sort()).toEqual(TOOLS.filter((t) => t !== 'render_probe'))
  })
  for (const [tool, [args, re]] of Object.entries(MALFORMED)) {
    it(tool, async () => {
      const { h: harness, dir } = await openFixture()
      const before = readFileSync(join(dir, 'scene.json'), 'utf8')
      const r = await harness.call(tool, args)
      expect(r.ok).toBe(false)
      expect(r.text).toMatch(re)
      expect(r.text).not.toMatch(/\n\s+at /)
      expect(readFileSync(join(dir, 'scene.json'), 'utf8')).toBe(before)
    })
  }

  it('a slot synonym is accepted, a wrong slot names the nearest', async () => {
    const { h: harness } = await openFixture()
    expect((await harness.call('element_edit', { id: 'logo', moveTo: 'bottom' })).ok).toBe(true)
    const r = await harness.call('element_edit', { id: 'logo', moveTo: 'cornr-tr' })
    expect(r.text).toMatch(/moveTo: "cornr-tr" is not a slot\. Did you mean "corner-tr"/)
  })

  it('a patch error names the field under patch', async () => {
    const { h: harness } = await openFixture()
    const r = await harness.call('element_edit', { id: 'title', patch: { role: 'headline' } })
    expect(r.ok).toBe(false)
    expect(r.text).toMatch(/^patch\.role: /)
  })

  it('removing an element others are timed off is refused', async () => {
    const { h: harness } = await openFixture()
    const r = await harness.call('element_remove', { id: 'title' })
    expect(r.ok).toBe(false)
    expect(r.text).toMatch(/id: "title" cannot be removed while other elements depend on it/)
  })
})

describe('history (undo and redo restore exact snapshots)', () => {
  it('undo, redo, and a new edit after undo drops the redo branch', async () => {
    const { h: harness, dir } = await openFixture()
    const read = () => readFileSync(join(dir, 'scene.json'), 'utf8')
    const snap = (n: number) => readFileSync(snapshotPath(dir, n), 'utf8')
    expect(read()).toBe(snap(1))
    for (const args of [
      { id: 'title', size: 'larger' },
      { id: 'logo', moveTo: 'corner-tr' },
      { id: 'subtitle', stack: { under: 'title', gap: 'small' } },
    ]) {
      expect((await harness.call('element_edit', args)).ok).toBe(true)
    }
    expect(read()).toBe(snap(4))

    let r = await harness.call('history', { action: 'undo' })
    expect(r.json).toMatchObject({ action: 'undo', at: 3 })
    expect(read()).toBe(snap(3))
    r = await harness.call('history', { action: 'undo', steps: 2 })
    expect(r.json).toMatchObject({ at: 1 })
    expect(read()).toBe(snap(1))
    expect((await harness.call('history', { action: 'undo' })).text).toMatch(
      /steps: nothing to undo/,
    )
    r = await harness.call('history', { action: 'redo', steps: 3 })
    expect(r.json).toMatchObject({ at: 4 })
    expect(read()).toBe(snap(4))
    expect((await harness.call('history', { action: 'redo' })).text).toMatch(
      /steps: nothing to redo/,
    )

    // The project in memory follows: the next edit builds on the restored scene.
    await harness.call('history', { action: 'undo', steps: 2 })
    expect(
      (await harness.call('element_edit', { id: 'title', patch: { color: 'brand' } })).ok,
    ).toBe(true)
    const list = await harness.call('history', { action: 'list' })
    const entries = (list.json!.entries as { n: number; summary: string }[]).map((e) => e.n)
    expect(entries).toEqual([1, 2, 3])
    expect(existsSync(snapshotPath(dir, 4))).toBe(false)
    expect(sceneOnDisk(dir).scenes[0]!.elements.find((e) => e.id === 'logo')).toMatchObject({
      placement: { slot: 'corner-bl' },
    })
    expect((await harness.call('history', { action: 'redo' })).ok).toBe(false)
  })
})

describe('element_edit and scenes', () => {
  it('returns the new box and the issues that involve the element', async () => {
    const { h: harness } = await openFixture()
    const r = await harness.call('element_edit', { id: 'logo', moveTo: 'title-center' })
    expect(r.ok, r.text).toBe(true)
    expect(r.json).toMatchObject({ id: 'logo', slot: 'title-center' })
    const issues = r.json!.issues as { kind: string; a?: string; b?: string }[]
    expect(issues.some((i) => i.kind === 'overlap' && [i.a, i.b].includes('title'))).toBe(true)
  })

  it('zOrder above another element reorders the scene', async () => {
    const { h: harness, dir } = await openFixture()
    expect((await harness.call('element_edit', { id: 'bg1', zOrder: 'above:title' })).ok).toBe(true)
    const ids = sceneOnDisk(dir).scenes[0]!.elements.map((e) => e.id)
    expect(ids.indexOf('bg1')).toBe(ids.indexOf('title') + 1)
  })

  it('scene_add after a scene, scene_edit move and remove keep the order right', async () => {
    const { h: harness } = await openFixture()
    let r = await harness.call('scene_add', { name: 'Middle', duration: 2, after: 's1' })
    expect(r.json).toMatchObject({ id: 's3', order: ['s1', 's3', 's2'] })
    r = await harness.call('scene_edit', { id: 's2', move: { after: 'start' } })
    expect(r.json).toMatchObject({ order: ['s2', 's1', 's3'] })
    r = await harness.call('scene_edit', { id: 's3', remove: true })
    expect(r.json).toMatchObject({ removed: 's3', order: ['s2', 's1'] })
  })

  it('project_settings with a new aspect re-lays out and reports the layout', async () => {
    const { h: harness } = await openFixture()
    const r = await harness.call('project_settings', { aspect: '9:16' })
    expect(r.json).toMatchObject({
      settings: { width: 1080, height: 1920 },
      layout: { summary: expect.any(String) },
    })
  })

  it('layout_report at t lists the visible elements and the summary', async () => {
    const { h: harness } = await openFixture()
    const r = await harness.call('layout_report', { t: 1 })
    expect(r.json).toMatchObject({ sceneId: 's1', summary: 'ok' })
    expect((r.json!.elements as { id: string }[]).map((e) => e.id)).toEqual([
      'bg1',
      'title',
      'subtitle',
      'logo',
    ])
  })
})

describe('resources (spec 6.2)', () => {
  it('serves the scene, the resolved scene, the guide, slots and presets', async () => {
    const { h: harness, dir } = await openFixture()
    const { resources } = await harness.client.listResources()
    expect(resources.map((r) => r.uri).sort()).toEqual(
      [
        'assets://characters',
        'assets://voices',
        'presets://animations',
        'presets://transitions',
        'scene://current',
        'scene://resolved',
        'slots://16:9',
        'slots://1:1',
        'slots://9:16',
        'style://guide',
      ].sort(),
    )
    const text = async (uri: string) =>
      ((await harness.client.readResource({ uri })).contents[0] as { text: string }).text
    expect(JSON.parse(await text('scene://current'))).toEqual(
      JSON.parse(readFileSync(join(dir, 'scene.json'), 'utf8')),
    )
    expect(JSON.parse(await text('scene://resolved')).settings).toMatchObject({
      width: 1920,
      height: 1080,
    })
    const guide = await text('style://guide')
    for (const word of [
      'title-center',
      'lower-third',
      'slide-left',
      'pulse',
      'crosszoom',
      'until end',
      'brand',
    ]) {
      expect(guide).toContain(word)
    }
    expect(JSON.parse(await text('slots://9:16')).slots['title-center']).toBeDefined()
    expect(JSON.parse(await text('presets://animations'))).toHaveLength(23)
    expect(JSON.parse(await text('presets://transitions'))).toHaveLength(8)
    expect(guide).toContain('character_add')
  })

  it('assets://characters lists the catalogue with actions, lengths, tint and files', async () => {
    const { h: harness } = await openFixture()
    const r = await harness.client.readResource({ uri: 'assets://characters' })
    const list = JSON.parse((r.contents[0] as { text: string }).text) as Record<string, unknown>[]
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      name: 'nikki',
      src: 'assets://characters/nikki/high.webm',
      facing: 'right',
      groundY: 2074,
      tint: { default: '#3B6EA8', mask: 'high.mask.webm' },
      actions: {
        idle: { seconds: 4, loop: 4, default: true },
        talk: { seconds: 3.6, loop: 3 },
        'walk-across': { crosses: true },
        karate: { seconds: 7.2, loop: 2.4 },
      },
    })
    expect((list[0]!.files as string[]).sort()).toEqual([
      'high.mask.webm',
      'high.webm',
      'info.json',
    ])
  })
})

describe('character_add and character edits (WP 2.3)', () => {
  it('opening a project brings a catalogue character to its current pack', async () => {
    const { h: harness, dir } = await openFixture()
    await harness.call('character_add', { asset: 'nikki', actions: ['wave'], id: 'n' })
    // As if the character had been packed again since: every action somewhere else in the video.
    const file = join(dir, 'scene.json')
    const now = JSON.parse(readFileSync(file, 'utf8'))
    const old = structuredClone(now)
    const nikki = old.assets.find((a: { id: string }) => a.id === 'nikki')
    nikki.meta.actions.wave.start -= 0.1
    delete nikki.meta.actions['walk-across']
    writeFileSync(file, JSON.stringify(old))
    const r = await harness.call('project_open', { path: dir })
    expect(r.json).toMatchObject({ charactersUpdated: ['nikki'] })
    expect(sceneOnDisk(dir)).toEqual(validateScene(now))
    const again = await harness.call('project_open', { path: dir })
    expect(again.json).not.toHaveProperty('charactersUpdated')
  })

  it('a catalogue name adds the asset once and places the character with its actions', async () => {
    const { h: harness, dir } = await openFixture()
    let r = await harness.call('character_add', { asset: 'nikki', actions: ['wave', 'talk'] })
    expect(r.ok, r.text).toBe(true)
    expect(r.json).toMatchObject({
      id: 'c2',
      scene: 's1',
      slot: 'character-left',
      asset: 'nikki',
      assetAdded: true,
      character: {
        asset: 'nikki',
        mirror: false,
        tint: '#1F6FEB',
        actions: [
          { name: 'wave', from: 0, to: 2, loops: 1 },
          { name: 'talk', from: 2, loops: expect.any(Number) },
        ],
      },
    })
    let scene = sceneOnDisk(dir)
    const asset = scene.assets.find((a) => a.id === 'nikki')
    expect(asset).toMatchObject({
      kind: 'character2d',
      src: 'assets://characters/nikki/high.webm',
      meta: { fps: 30, groundY: 2074, tint: { mask: 'mask' } },
    })
    // The second Nikki reuses the asset; the right slot mirrors her (she faces right).
    r = await harness.call('character_add', {
      asset: 'nikki',
      slot: 'character-right',
      actions: ['point'],
      scene: 's2',
    })
    expect(r.ok, r.text).toBe(true)
    expect(r.json).toMatchObject({ id: 'c3', scene: 's2', assetAdded: false })
    expect((r.json!.character as { mirror: boolean }).mirror).toBe(true)
    scene = sceneOnDisk(dir)
    expect(scene.assets.filter((a) => a.id === 'nikki')).toHaveLength(1)
  })

  it('a wrong action names the nearest one under actions[i].name; a wrong slot names a slot', async () => {
    const { h: harness, dir } = await openFixture()
    const before = readFileSync(join(dir, 'scene.json'), 'utf8')
    let r = await harness.call('character_add', { asset: 'synth', actions: ['idle', 'wav'] })
    expect(r.ok).toBe(false)
    expect(r.text).toMatch(
      /^actions\[1\]\.name: action of "synth" "wav" unknown; did you mean "wave"\?/,
    )
    r = await harness.call('character_add', {
      asset: 'synth',
      actions: ['idle'],
      slot: 'charcter-left',
    })
    expect(r.text).toMatch(/^slot: "charcter-left" is not a slot\. Did you mean "character-left"/)
    r = await harness.call('character_add', { asset: 'logo', actions: ['idle'] })
    expect(r.text).toMatch(/^asset: "logo" is an image, not a character\./)
    r = await harness.call('character_add', { asset: 'synth', actions: ['idle'], tint: 'blu' })
    expect(r.text).toMatch(/^tint: colour "blu" unknown/)
    expect(readFileSync(join(dir, 'scene.json'), 'utf8')).toBe(before)
  })

  it('element_edit patches actions, tint and mirror, and moving to the right slot mirrors', async () => {
    const { h: harness, dir } = await openFixture()
    let r = await harness.call('element_edit', {
      id: 'c1',
      patch: { actions: [{ name: 'wave' }, { name: 'talk', duration: 2 }], tint: 'coral' },
    })
    expect(r.ok, r.text).toBe(true)
    expect(r.json).toMatchObject({
      character: {
        tint: '#FF7F50',
        mirror: false,
        actions: [
          { name: 'wave', from: 0, to: 2 },
          { name: 'talk', from: 2, to: 3, truncated: false },
        ],
      },
    })
    r = await harness.call('element_edit', { id: 'c1', moveTo: 'character-right' })
    expect(r.ok, r.text).toBe(true)
    expect(r.json).toMatchObject({ slot: 'character-right', character: { mirror: true } })
    r = await harness.call('element_edit', { id: 'c1', patch: { mirror: true } })
    expect(r.json).toMatchObject({ character: { mirror: false } })
    r = await harness.call('element_edit', { id: 'c1', patch: { actions: [{ name: 'tlk' }] } })
    expect(r.ok).toBe(false)
    expect(r.text).toMatch(/^patch\.actions\[0\]\.name: .*did you mean "talk"/)
    const c1 = sceneOnDisk(dir).scenes[1]!.elements.find((e) => e.id === 'c1')
    expect(c1).toMatchObject({
      mirror: true,
      tint: 'coral',
      placement: { slot: 'character-right' },
    })
  })
})
