import { spawn } from 'node:child_process'
import { findSpeech, type SpeechRange } from '@oratostudio/scene-schema'
import { findFfmpeg } from '../ffmpeg.js'

const RATE = 16000

/** The speech in any audio file ffmpeg reads (spec 9.3). */
export function speechInFile(file: string, ffmpeg = findFfmpeg().path): Promise<SpeechRange[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      ffmpeg,
      [
        '-v',
        'error',
        '-nostdin',
        '-i',
        file,
        '-vn',
        '-ac',
        '1',
        '-ar',
        `${RATE}`,
        '-f',
        's16le',
        '-',
      ],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    )
    const chunks: Buffer[] = []
    let stderr = ''
    child.stdout.on('data', (b: Buffer) => chunks.push(b))
    child.stderr.setEncoding('utf8').on('data', (s: string) => (stderr = (stderr + s).slice(-4000)))
    child.on('error', reject)
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg cannot read the voice: ${stderr.trim()}`))
      const pcm = Buffer.concat(chunks)
      const samples = new Float32Array(pcm.length >> 1)
      for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768
      resolve(findSpeech(samples, RATE))
    })
  })
}
