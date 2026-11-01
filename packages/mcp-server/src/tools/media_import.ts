import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { findFfprobe } from '@oratostudio/render-host'
import { nearest, validateScene, type AssetT } from '@oratostudio/scene-schema'
import { characterMeta, readCharacterFolder, variantsFor } from '../characters.js'
import { requireProject, type Context } from '../context.js'
import { description } from '../descriptions.js'
import { guarded, ok, ToolError } from '../errors.js'
import { commit } from '../mutate.js'
import { FILES, writeAtomic } from '../project.js'
import { allIds } from './element_add.js'

// media_import (spec 6.1, 4): copy a file into media/<id>.<ext>, probe it with ffprobe, add
// it to the scene's assets. Probe results are cached in media/index.json by file, size and
// mtime, so re-imports and later tools do not probe again. A character folder (info.json plus
// an alpha WebM, WP 2.3) is copied whole to media/<id>/ and becomes a character2d asset with
// the info.json fields in its meta (spec 3.1, 9.1).

export const mediaImportInput = {
  path: z
    .string()
    .optional()
    .describe(
      'A file path, or a character folder (info.json plus alpha WebM); relative paths try the project folder, then the working directory.',
    ),
  url: z.string().optional().describe('An http(s) URL to download.'),
  id: z.string().optional().describe('Asset id. Default: from the file name.'),
}

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif'])
const FONT_EXT = new Set(['.ttf', '.otf', '.woff', '.woff2'])

export type MediaKind = 'image' | 'video' | 'audio' | 'font'

export interface ProbedMedia {
  kind: MediaKind
  meta: {
    width?: number
    height?: number
    duration?: number
    hasAlpha?: boolean
    hasAudio?: boolean
  }
}

interface FfStream {
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
  pix_fmt?: string
  duration?: string
  tags?: Record<string, string>
  disposition?: { attached_pic?: number }
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

/** Probe one media file: its kind and the meta the resolver and renderer use. */
export function probeFile(file: string, ffprobe = findFfprobe().path): ProbedMedia {
  const ext = extname(file).toLowerCase()
  if (FONT_EXT.has(ext)) return { kind: 'font', meta: {} }
  const r = spawnSync(
    ffprobe,
    ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
  )
  if (r.status !== 0) {
    const tail = (r.stderr ?? '').trim().split(/\r?\n/).slice(-20).join('\n')
    throw new ToolError(
      `path: ffprobe cannot read ${basename(file)}; it is not a media file ffmpeg knows.\n${tail}`,
    )
  }
  const json = JSON.parse(r.stdout) as { streams?: FfStream[]; format?: { duration?: string } }
  const streams = json.streams ?? []
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const audio = streams.find((s) => s.codec_type === 'audio')
  const duration = Number(json.format?.duration ?? video?.duration ?? audio?.duration ?? NaN)
  const alpha = (s: FfStream) =>
    /^(yuva|rgba|bgra|argb|abgr|ya|gbrap|pal8)/.test(s.pix_fmt ?? '') ||
    s.tags?.alpha_mode === '1' ||
    s.tags?.ALPHA_MODE === '1'
  if (video && (IMAGE_EXT.has(ext) || !Number.isFinite(duration) || duration === 0)) {
    return {
      kind: 'image',
      meta: {
        width: video.width!,
        height: video.height!,
        ...(alpha(video) ? { hasAlpha: true } : {}),
      },
    }
  }
  if (video) {
    return {
      kind: 'video',
      meta: {
        width: video.width!,
        height: video.height!,
        duration: r3(duration),
        ...(alpha(video) ? { hasAlpha: true } : {}),
        hasAudio: Boolean(audio),
      },
    }
  }
  if (audio) return { kind: 'audio', meta: { duration: r3(duration) } }
  throw new ToolError(`path: ${basename(file)} has no picture or sound stream.`)
}

interface IndexEntry {
  size: number
  mtimeMs: number
  probe: ProbedMedia
}

function indexFile(dir: string): string {
  return join(dir, FILES.media, 'index.json')
}

function readIndex(dir: string): Record<string, IndexEntry> {
  const f = indexFile(dir)
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Record<string, IndexEntry>) : {}
}

/** Probe through the media/index.json cache. */
export function probeCached(projectDir: string, file: string): ProbedMedia {
  const idx = readIndex(projectDir)
  const key = basename(file)
  const st = statSync(file)
  const hit = idx[key]
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.probe
  const probe = probeFile(file)
  idx[key] = { size: st.size, mtimeMs: st.mtimeMs, probe }
  writeAtomic(indexFile(projectDir), JSON.stringify(idx, null, 2) + '\n')
  return probe
}

type Located = { file: string } | { folder: string }

/**
 * Find the file, or a character folder (a folder holding info.json, or that info.json itself),
 * or explain where it was looked for and name the nearest file there.
 */
function locate(path: string, projectDir: string): Located {
  const candidates = isAbsolute(path) ? [path] : [resolve(projectDir, path), resolve(path)]
  for (const c of candidates) {
    if (!existsSync(c)) continue
    const st = statSync(c)
    if (st.isFile()) return basename(c) === 'info.json' ? { folder: dirname(c) } : { file: c }
    if (st.isDirectory()) {
      if (existsSync(join(c, 'info.json'))) return { folder: c }
      throw new ToolError(
        `path: ${c} is a folder without info.json. Give a media file, or a character folder holding info.json and its alpha WebM.`,
      )
    }
  }
  const where = candidates[0]!
  const folder = dirname(where)
  const files = existsSync(folder) ? readdirSync(folder) : []
  const hint = nearest(basename(where), files, {})
  throw new ToolError(
    `path: no file at ${candidates.join(' or ')}.${hint ? ` Did you mean "${hint.value}"?` : ''}${files.length && files.length <= 30 ? ` Files there: ${files.join(', ')}.` : ''}`,
  )
}

function idFrom(name: string, taken: Set<string>): string {
  let base = basename(name, extname(name))
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .replace(/-+$/, '')
  if (!base) base = 'media'
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`
}

async function download(
  url: string,
  projectDir: string,
  taken: Set<string>,
  id?: string,
): Promise<string> {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    throw new ToolError(`url: "${url}" is not a URL. Give an http or https address.`)
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new ToolError(`url: only http and https are supported, not ${u.protocol}`)
  }
  const res = await fetch(u)
  if (!res.ok)
    throw new ToolError(`url: the server answered ${res.status} ${res.statusText} for ${url}`)
  const name = basename(u.pathname) || 'download'
  const file = join(
    projectDir,
    FILES.media,
    `${id ?? idFrom(name, taken)}.download${extname(name)}`,
  )
  writeFileSync(file, Buffer.from(await res.arrayBuffer()))
  return file
}

/** Files of a character folder worth carrying into the project. */
const CHARACTER_FILES = /\.webm$|^info\.json$|^thumbnail\.png$|^LICENSE/i

/**
 * Import a character folder: copy it to media/<id>/, probe its best video, and build the
 * character2d asset with the info.json fields in meta.
 */
export function importCharacterFolder(
  projectDir: string,
  folder: string,
  taken: Set<string>,
  wantedId?: string,
): AssetT {
  const entry = readCharacterFolder(folder, basename(folder))
  if (!('info' in entry)) {
    throw new ToolError(`path: ${basename(folder)}: ${entry.errors.join('; ')}.`)
  }
  const id = wantedId ?? idFrom(entry.info.name, taken)
  const dest = join(projectDir, FILES.media, id)
  if (resolve(folder) !== resolve(dest)) {
    mkdirSync(dest, { recursive: true })
    for (const f of entry.files) {
      if (CHARACTER_FILES.test(f)) copyFileSync(join(folder, f), join(dest, f))
    }
  }
  const probe = probeFile(join(dest, entry.video))
  if (probe.kind !== 'video') {
    throw new ToolError(`path: ${entry.video} in ${basename(folder)} is not a video.`)
  }
  return {
    id,
    kind: 'character2d',
    src: `${FILES.media}/${id}/${entry.video}`,
    meta: characterMeta(entry.info, probe.meta, variantsFor(entry, `${FILES.media}/${id}/`)),
  }
}

export function registerMediaImport(server: McpServer, ctx: Context): void {
  server.registerTool(
    'media_import',
    {
      title: 'Import a media file',
      description: description('media_import'),
      inputSchema: mediaImportInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        if (!args.path === !args.url)
          throw new ToolError('path: give either path or url, one of them.')
        const taken = allIds(project.scene)
        if (args.id !== undefined && taken.has(args.id)) {
          throw new ToolError(
            `id: "${args.id}" is already used in this project. Choose another id or omit it.`,
          )
        }
        const found: Located = args.path
          ? locate(args.path, project.dir)
          : { file: await download(args.url!, project.dir, taken, args.id) }
        let asset: AssetT
        if ('folder' in found) {
          asset = importCharacterFolder(project.dir, found.folder, taken, args.id)
        } else {
          const src = found.file
          const id = args.id ?? idFrom(src, taken)
          const ext = extname(src).toLowerCase()
          const target = join(project.dir, FILES.media, `${id}${ext}`)
          if (resolve(src) !== resolve(target)) copyFileSync(src, target)
          const probe = probeCached(project.dir, target)
          asset = { id, kind: probe.kind, src: `${FILES.media}/${id}${ext}`, meta: probe.meta }
        }
        const next = structuredClone(project.scene)
        next.assets.push(asset)
        const scene = validateScene(next)
        const actions = asset.meta.actions ? Object.keys(asset.meta.actions) : null
        const { history } = await commit(ctx, project, scene, {
          tool: 'media_import',
          args,
          summary: `imported ${asset.kind} "${asset.id}"${actions ? ` (${actions.length} actions)` : ''}`,
        })
        return ok({ asset, ...(actions ? { actions } : {}), history })
      }),
  )
}
