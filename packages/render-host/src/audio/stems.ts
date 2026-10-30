import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import type { ResolvedScene } from '@oratostudio/scene-schema'
import { runFfmpeg } from './run.js'

// Audio stems (spec 07, section 8.4): one FLAC per sounding element, exactly as long as the
// element's time window, at 48 kHz stereo, with trim, loop, speed, volume and fades applied.
// Cached under renders/stems by a key of everything that shapes the sound, so a re-render
// after a layout edit reuses every stem.

export const SAMPLE_RATE = 48000
/** Bumped when the stem filter graph changes, so old cached stems are not reused. */
const STEM_VERSION = 1

export interface AudioSource {
  /** Element or audio id. */
  id: string
  kind: 'audio' | 'video'
  /** Absolute path of the media file. */
  file: string
  /** Global seconds. */
  start: number
  end: number
  trimStart: number
  trimEnd: number | null
  loop: boolean
  volume: number
  fadeIn: number
  fadeOut: number
  speed: number
}

/** Where an asset `src` lives on disk: `assets://` in packages/assets, else the project. */
export function assetFile(src: string, projectDir: string, assetsDir: string): string {
  if (src.startsWith('assets://')) return join(assetsDir, src.slice('assets://'.length))
  return isAbsolute(src) ? src : resolve(projectDir, src)
}

/**
 * Everything that sounds: project and scene audio, and video elements whose file has an audio
 * stream (`hasAudio` decides, usually from ffprobe). Elements with no length are skipped.
 */
export function audioSources(
  scene: ResolvedScene,
  projectDir: string,
  assetsDir: string,
  hasAudio: (file: string) => boolean,
): AudioSource[] {
  const assets = new Map(scene.assets.map((a) => [a.id, a]))
  const out: AudioSource[] = []
  for (const a of scene.audio) {
    const asset = assets.get(a.asset)
    if (!asset || a.end <= a.start) continue
    const src = a.source
    out.push({
      id: a.id,
      kind: 'audio',
      file: assetFile(asset.src, projectDir, assetsDir),
      start: a.start,
      end: a.end,
      trimStart: src.trim?.start ?? 0,
      trimEnd: src.trim?.end ?? null,
      loop: false,
      volume: a.volume,
      fadeIn: src.fadeIn ?? 0,
      fadeOut: src.fadeOut ?? 0,
      speed: src.speed ?? 1,
    })
  }
  for (const sec of scene.scenes) {
    for (const el of sec.elements) {
      if (el.source.type !== 'video' || !el.asset || el.end <= el.start) continue
      const v = el.source
      if (v.volume === 0) continue
      const asset = assets.get(el.asset)
      if (!asset) continue
      const file = assetFile(asset.src, projectDir, assetsDir)
      if (!hasAudio(file)) continue
      out.push({
        id: el.id,
        kind: 'video',
        file,
        start: el.start,
        end: el.end,
        trimStart: v.trim?.start ?? 0,
        trimEnd: v.trim?.end ?? null,
        loop: v.loop ?? false,
        volume: v.volume ?? 1,
        fadeIn: 0,
        fadeOut: 0,
        speed: 1,
      })
    }
  }
  return out
}

const n6 = (v: number) => Number(v.toFixed(6))

/** `atempo` takes 0.5 to 100 per instance; chain halves below 0.5. */
function tempoFilters(speed: number): string[] {
  if (speed === 1) return []
  const out: string[] = []
  let s = speed
  while (s < 0.5) {
    out.push('atempo=0.5')
    s /= 0.5
  }
  out.push(`atempo=${n6(s)}`)
  return out
}

/** The ffmpeg arguments that turn a source into its stem file (pure; unit-tested). */
export function stemArgs(src: AudioSource, outFile: string): string[] {
  const dur = n6(src.end - src.start)
  const f: string[] = []
  const trim =
    src.trimEnd !== null ? `atrim=start=${n6(src.trimStart)}:end=${n6(src.trimEnd)}` : null
  if (trim) f.push(trim)
  else if (src.trimStart > 0) f.push(`atrim=start=${n6(src.trimStart)}`)
  f.push('asetpts=PTS-STARTPTS', `aresample=${SAMPLE_RATE}`, ...tempoFilters(src.speed))
  if (src.loop) {
    // Loop the trimmed segment, whatever its length, until the window is full.
    f.push('aloop=loop=-1:size=2147483647')
  }
  if (src.volume !== 1) f.push(`volume=${n6(src.volume)}`)
  // Exactly the window: silence after a short source, cut after a long one.
  f.push(`apad=whole_dur=${dur}`, `atrim=end=${dur}`, 'asetpts=PTS-STARTPTS')
  if (src.fadeIn > 0) f.push(`afade=t=in:st=0:d=${n6(Math.min(src.fadeIn, dur))}`)
  if (src.fadeOut > 0) {
    const d = Math.min(src.fadeOut, dur)
    f.push(`afade=t=out:st=${n6(dur - d)}:d=${n6(d)}`)
  }
  return [
    '-i',
    src.file,
    '-vn',
    '-af',
    f.join(','),
    '-ac',
    '2',
    '-ar',
    String(SAMPLE_RATE),
    '-c:a',
    'flac',
    outFile,
  ]
}

/** Cache key: the source file (path, size, mtime) and every parameter of the stem. */
export function stemKey(src: AudioSource): string {
  let stamp = 'missing'
  try {
    const st = statSync(src.file)
    stamp = `${st.size}:${st.mtimeMs}`
  } catch {
    // ffmpeg reports the missing file when the stem is built.
  }
  const { id: _id, kind: _kind, start, end, ...shape } = src
  void _id
  void _kind
  return createHash('sha1')
    .update(JSON.stringify({ v: STEM_VERSION, stamp, len: n6(end - start), ...shape }))
    .digest('hex')
    .slice(0, 20)
}

export interface Stem {
  source: AudioSource
  file: string
  /** True when the stem was taken from the cache. */
  cached: boolean
}

/** Build (or reuse) the stem for a source in `stemsDir`. */
export async function ensureStem(
  ffmpeg: string,
  src: AudioSource,
  stemsDir: string,
): Promise<Stem> {
  mkdirSync(stemsDir, { recursive: true })
  const file = join(stemsDir, `${stemKey(src)}.flac`)
  if (existsSync(file)) return { source: src, file, cached: true }
  const part = `${file}.part.flac`
  await runFfmpeg(ffmpeg, stemArgs(src, part))
  renameSync(part, file)
  return { source: src, file, cached: false }
}
