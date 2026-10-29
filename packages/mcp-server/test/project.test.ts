import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { historyCount, listHistory, snapshot } from '../src/history.js'
import {
  createProject,
  hasProject,
  nextRenderPath,
  openProject,
  summarize,
  writeScene,
} from '../src/project.js'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oratostudio-project-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('project folder (spec 07, section 4)', () => {
  it('createProject lays out scene.json, project.json, media/, renders/, history/', () => {
    const p = createProject(dir, { name: 'Launch', duration: 3 })
    for (const f of ['scene.json', 'project.json', 'media', 'renders', 'history']) {
      expect(existsSync(join(dir, f)), f).toBe(true)
    }
    expect(p.meta.name).toBe('Launch')
    expect(p.scene.scenes[0]).toMatchObject({ id: 's1', duration: 3, elements: [] })
    expect(p.scene.settings.palette.brand).toBe('#1F6FEB')
    expect(summarize(p)).toMatchObject({ duration: 3, settings: { width: 1920, height: 1080 } })
  })

  it('create options reach the settings and bad words get a nearest value', () => {
    const p = createProject(dir, { aspect: '9:16', fps: 25, background: 'navy' })
    expect(summarize(p).settings).toMatchObject({ width: 1080, height: 1920, fps: 25 })
    expect(summarize(p).settings.background).toBe('#000080')
    rmSync(dir, { recursive: true, force: true })
    expect(() => createProject(dir, { aspect: '16x9' })).toThrow(
      /aspect "16x9" unknown; did you mean "16:9"/,
    )
  })

  it('openProject reads back what createProject wrote and refuses an empty folder', () => {
    createProject(dir, { name: 'Again' })
    const p = openProject(dir)
    expect(p.meta.name).toBe('Again')
    expect(hasProject(dir)).toBe(true)
    const empty = mkdtempSync(join(tmpdir(), 'oratostudio-empty-'))
    try {
      expect(() => openProject(empty)).toThrow(/no scene\.json in .*create: \{ name \}/)
    } finally {
      rmSync(empty, { recursive: true, force: true })
    }
  })

  it('writeScene is atomic: no .tmp left behind and the file parses', () => {
    const p = createProject(dir)
    const scene = structuredClone(p.scene)
    scene.scenes[0]!.name = 'Renamed'
    writeScene(dir, scene)
    expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([])
    expect(JSON.parse(readFileSync(join(dir, 'scene.json'), 'utf8')).scenes[0].name).toBe('Renamed')
  })

  it('history snapshots are numbered from 0001 and logged in order', () => {
    const p = createProject(dir)
    expect(historyCount(dir)).toBe(0)
    const n1 = snapshot(dir, p.scene, { tool: 'project_open', args: {}, summary: 'created' })
    const n2 = snapshot(dir, p.scene, { tool: 'element_add', args: { x: 1 }, summary: 'added t1' })
    expect([n1, n2]).toEqual([1, 2])
    expect(existsSync(join(dir, 'history', '0001.json'))).toBe(true)
    expect(existsSync(join(dir, 'history', '0002.json'))).toBe(true)
    const log = listHistory(dir)
    expect(log.map((e) => e.tool)).toEqual(['project_open', 'element_add'])
    expect(log[1]).toMatchObject({ n: 2, args: { x: 1 }, summary: 'added t1' })
    expect(JSON.parse(readFileSync(join(dir, 'history', '0002.json'), 'utf8'))).toEqual(p.scene)
  })

  it('render files are numbered per quality', () => {
    createProject(dir)
    expect(nextRenderPath(dir, 'draft')).toBe(join(dir, 'renders', 'draft-0001.mp4'))
    writeFileSync(join(dir, 'renders', 'draft-0001.mp4'), '')
    writeFileSync(join(dir, 'renders', 'draft-0007.mp4'), '')
    expect(nextRenderPath(dir, 'draft')).toBe(join(dir, 'renders', 'draft-0008.mp4'))
    expect(nextRenderPath(dir, 'final')).toBe(join(dir, 'renders', 'final-0001.mp4'))
  })
})
