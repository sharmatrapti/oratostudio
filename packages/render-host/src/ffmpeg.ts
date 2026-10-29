import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

export interface ToolLocation {
  /** Absolute path, or the bare command name when found on PATH. */
  path: string
  /** Where it came from. */
  source: 'path' | 'static'
}

function onPath(cmd: string): boolean {
  const r = spawnSync(cmd, ['-version'], { stdio: 'ignore', windowsHide: true })
  return r.status === 0
}

/**
 * ffmpeg: the system binary on PATH is preferred (full build, h264_nvenc, libvpx-vp9),
 * the `ffmpeg-static` package is the fallback for machines without one.
 */
export function findFfmpeg(): ToolLocation {
  if (onPath('ffmpeg')) return { path: 'ffmpeg', source: 'path' }
  const staticPath = require('ffmpeg-static') as string | null
  if (staticPath && existsSync(staticPath)) return { path: staticPath, source: 'static' }
  throw new Error(
    'ffmpeg not found: nothing on PATH and the ffmpeg-static binary is missing. ' +
      'Install ffmpeg or run `pnpm install` with its install script allowed (see pnpm-workspace.yaml).',
  )
}

/** Same rule for ffprobe, with `ffprobe-static` as the fallback. */
export function findFfprobe(): ToolLocation {
  if (onPath('ffprobe')) return { path: 'ffprobe', source: 'path' }
  const mod = require('ffprobe-static') as { path?: string } | string
  const staticPath = typeof mod === 'string' ? mod : mod.path
  if (staticPath && existsSync(staticPath)) return { path: staticPath, source: 'static' }
  throw new Error(
    'ffprobe not found: nothing on PATH and the ffprobe-static binary is missing. ' +
      'Install ffmpeg (it ships ffprobe) or allow the ffprobe-static install script.',
  )
}
