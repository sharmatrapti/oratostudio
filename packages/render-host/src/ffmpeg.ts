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

/** First line of `ffmpeg -version`, e.g. "ffmpeg version 8.1-full_build-www.gyan.dev ...". */
export function ffmpegVersion(ffmpeg: string): string {
  const r = spawnSync(ffmpeg, ['-version'], { encoding: 'utf8', windowsHide: true })
  return (r.stdout ?? '').split(/\r?\n/)[0] ?? ''
}

export interface NvencCheck {
  available: boolean
  /** Wall-clock ms for a one-second 720p30 test encode, when it worked. */
  testEncodeMs: number | null
  /** Last line of stderr when it failed. */
  error: string | null
}

/**
 * A real one-second test encode, not an `-encoders` grep: on driver 457.49 the encoder was
 * listed and failed at runtime with "Cannot load cuMemAllocAsync" (04-decisions, Measurements).
 */
export function checkNvenc(ffmpeg: string): NvencCheck {
  const t0 = performance.now()
  const r = spawnSync(
    ffmpeg,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=1280x720:rate=30',
      '-t',
      '1',
      '-c:v',
      'h264_nvenc',
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
  )
  const ms = performance.now() - t0
  if (r.status === 0) return { available: true, testEncodeMs: Math.round(ms), error: null }
  const lines = (r.stderr ?? '').trim().split(/\r?\n/)
  return { available: false, testEncodeMs: null, error: lines[lines.length - 1] ?? 'unknown error' }
}
