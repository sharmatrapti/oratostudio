import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import {
  resolveScene,
  validateScene,
  type ResolvedScene,
  type Scene,
  type SceneInput,
} from '@oratostudio/scene-schema'
import { ToolError } from './errors.js'

// Project folder (spec 07, section 4): scene.json, project.json, media/, renders/, history/.
// scene.json is written atomically (.tmp then rename). Media is referenced by relative path.

export const FILES = {
  scene: 'scene.json',
  meta: 'project.json',
  media: 'media',
  renders: 'renders',
  history: 'history',
} as const

export interface LastRender {
  path: string
  quality: 'draft' | 'final'
  durationSeconds: number
  at: string
}

export interface ProjectMeta {
  name: string
  createdAt: string
  schemaVersion: 1
  lastRender: LastRender | null
}

export interface OpenProject {
  /** Absolute folder path. */
  dir: string
  meta: ProjectMeta
  scene: Scene
}

export interface CreateOptions {
  name?: string | undefined
  aspect?: string | undefined
  width?: number | undefined
  height?: number | undefined
  fps?: number | undefined
  background?: string | undefined
  transparent?: boolean | undefined
  /** Length of the first scene in seconds. Default 5. */
  duration?: number | undefined
}

export function hasProject(dir: string): boolean {
  return existsSync(join(dir, FILES.scene))
}

/** Create the folder layout, a scene with one empty section, and project.json. */
export function createProject(dirInput: string, opts: CreateOptions = {}): OpenProject {
  const dir = resolve(dirInput)
  if (hasProject(dir))
    throw new ToolError(`path: ${dir} already holds a project; open it without create`)
  const settings: Record<string, unknown> = {}
  if (opts.aspect !== undefined) settings.aspect = opts.aspect
  if (opts.width !== undefined) settings.width = opts.width
  if (opts.height !== undefined) settings.height = opts.height
  if (opts.fps !== undefined) settings.fps = opts.fps
  if (opts.background !== undefined) settings.background = opts.background
  if (opts.transparent !== undefined) settings.transparent = opts.transparent
  const input: SceneInput = {
    version: 1,
    settings: settings as SceneInput['settings'],
    assets: [],
    scenes: [{ id: 's1', name: 'Scene 1', duration: opts.duration ?? 5, elements: [] }],
    audio: [],
  }
  const scene = validateScene(input)
  resolveScene(scene)

  for (const sub of [FILES.media, FILES.renders, FILES.history]) {
    mkdirSync(join(dir, sub), { recursive: true })
  }
  const meta: ProjectMeta = {
    name: opts.name ?? basename(dir),
    createdAt: new Date().toISOString(),
    schemaVersion: 1,
    lastRender: null,
  }
  writeScene(dir, scene)
  writeMeta(dir, meta)
  return { dir, meta, scene }
}

/** Open an existing project; scene.json is validated on the way in. */
export function openProject(dirInput: string): OpenProject {
  const dir = resolve(dirInput)
  if (!hasProject(dir)) {
    throw new ToolError(
      `path: no ${FILES.scene} in ${dir}. Pass create: { name } to start a project there.`,
    )
  }
  const scene = validateScene(JSON.parse(readFileSync(join(dir, FILES.scene), 'utf8')))
  const meta = readMeta(dir)
  for (const sub of [FILES.media, FILES.renders, FILES.history]) {
    mkdirSync(join(dir, sub), { recursive: true })
  }
  return { dir, meta, scene }
}

export function readMeta(dir: string): ProjectMeta {
  const file = join(dir, FILES.meta)
  if (!existsSync(file)) {
    const meta: ProjectMeta = {
      name: basename(dir),
      createdAt: new Date().toISOString(),
      schemaVersion: 1,
      lastRender: null,
    }
    writeMeta(dir, meta)
    return meta
  }
  return JSON.parse(readFileSync(file, 'utf8')) as ProjectMeta
}

export function writeMeta(dir: string, meta: ProjectMeta): void {
  writeAtomic(join(dir, FILES.meta), JSON.stringify(meta, null, 2) + '\n')
}

export function writeScene(dir: string, scene: Scene): void {
  writeAtomic(join(dir, FILES.scene), JSON.stringify(scene, null, 2) + '\n')
}

/** Write `.tmp` beside the target, then rename over it. */
export function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.tmp`
  writeFileSync(tmp, text)
  renameSync(tmp, file)
}

/** `renders/draft-0001.mp4`, numbered after the highest existing file of that quality. */
export function nextRenderPath(dir: string, quality: 'draft' | 'final', ext = 'mp4'): string {
  const rendersDir = join(dir, FILES.renders)
  mkdirSync(rendersDir, { recursive: true })
  const re = new RegExp(`^${quality}-(\\d{4})\\.`)
  let max = 0
  for (const f of readdirSync(rendersDir)) {
    const m = re.exec(f)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return join(rendersDir, `${quality}-${String(max + 1).padStart(4, '0')}.${ext}`)
}

export interface ProjectSummary {
  path: string
  name: string
  settings: ResolvedScene['settings']
  duration: number
  scenes: Array<{
    id: string
    name: string | null
    start: number
    end: number
    duration: number
    elements: string[]
  }>
  assets: Array<{ id: string; kind: string; src: string }>
  audio: string[]
  lastRender: LastRender | null
}

export function summarize(p: OpenProject): ProjectSummary {
  const r = resolveScene(p.scene)
  return {
    path: p.dir,
    name: p.meta.name,
    settings: r.settings,
    duration: r.duration,
    scenes: r.scenes.map((s, i) => ({
      id: s.id,
      name: p.scene.scenes[i]?.name ?? null,
      start: s.start,
      end: s.end,
      duration: s.duration,
      elements: p.scene.scenes[i]?.elements.map((e) => e.id) ?? [],
    })),
    assets: p.scene.assets.map((a) => ({ id: a.id, kind: a.kind, src: a.src })),
    audio: p.scene.audio.map((a) => a.id),
    lastRender: p.meta.lastRender,
  }
}
