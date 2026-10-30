import { extname } from 'node:path'
import { runFfmpeg } from './run.js'

// Final mux (spec 07, section 8.4): the encoded video stream copied untouched, the mix encoded
// to AAC for MP4 or Opus for WebM (alpha output). No `-shortest`: the mix is already exactly
// the video's length, and `-shortest` can drop the last video frame to AAC packet rounding.

export function muxArgs(video: string, audio: string, out: string): string[] {
  const webm = extname(out).toLowerCase() === '.webm'
  return [
    '-i',
    video,
    '-i',
    audio,
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-c:v',
    'copy',
    ...(webm ? ['-c:a', 'libopus', '-b:a', '192k'] : ['-c:a', 'aac', '-b:a', '256k']),
    ...(webm ? [] : ['-movflags', '+faststart']),
    out,
  ]
}

export function muxAudio(ffmpeg: string, video: string, audio: string, out: string): Promise<void> {
  return runFfmpeg(ffmpeg, muxArgs(video, audio, out))
}
