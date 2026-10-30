import { spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'

export interface VideoStreamInfo {
  codec: string
  width: number
  height: number
  /** Frames actually decoded by ffprobe (`-count_frames`). */
  frames: number
  /** Nominal frame rate from `r_frame_rate`. */
  fps: number
  durationSeconds: number
}

export interface MediaInfo {
  video: VideoStreamInfo | null
  audioStreams: number
  durationSeconds: number
}

interface FfprobeJson {
  streams?: Array<{
    codec_type?: string
    codec_name?: string
    width?: number
    height?: number
    nb_read_frames?: string
    nb_frames?: string
    r_frame_rate?: string
    duration?: string
  }>
  format?: { duration?: string }
}

function parseRate(r: string | undefined): number {
  if (!r) return 0
  const [n, d] = r.split('/').map(Number)
  if (!n) return 0
  return d ? n / d : n
}

/** ffprobe a file: codec, size, exact frame count, fps, duration, audio stream count. */
export function probeMedia(ffprobe: string, file: string): MediaInfo {
  const r = spawnSync(
    ffprobe,
    [
      '-v',
      'error',
      '-count_frames',
      '-print_format',
      'json',
      '-show_streams',
      '-show_format',
      file,
    ],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
  )
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr}`)
  const json = JSON.parse(r.stdout) as FfprobeJson
  const v = json.streams?.find((s) => s.codec_type === 'video')
  const video: VideoStreamInfo | null = v
    ? {
        codec: v.codec_name ?? '',
        width: v.width ?? 0,
        height: v.height ?? 0,
        frames: Number(v.nb_read_frames ?? v.nb_frames ?? 0),
        fps: parseRate(v.r_frame_rate),
        durationSeconds: Number(v.duration ?? json.format?.duration ?? 0),
      }
    : null
  return {
    video,
    audioStreams: json.streams?.filter((s) => s.codec_type === 'audio').length ?? 0,
    durationSeconds: Number(json.format?.duration ?? 0),
  }
}

const audioStreamCache = new Map<string, boolean>()

/** True when the file has an audio stream (cached per path, size and mtime). */
export function hasAudioStream(ffprobe: string, file: string): boolean {
  let key: string
  try {
    const st = statSync(file)
    key = `${file}:${st.size}:${st.mtimeMs}`
  } catch {
    return false
  }
  const hit = audioStreamCache.get(key)
  if (hit !== undefined) return hit
  const r = spawnSync(
    ffprobe,
    [
      '-v',
      'error',
      '-select_streams',
      'a',
      '-show_entries',
      'stream=index',
      '-of',
      'csv=p=0',
      file,
    ],
    { encoding: 'utf8', windowsHide: true },
  )
  const has = r.status === 0 && r.stdout.trim().length > 0
  audioStreamCache.set(key, has)
  return has
}
