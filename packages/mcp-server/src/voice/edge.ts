import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assetsDir, findFfmpeg } from '@oratostudio/render-host'
import type { Voice, VoiceProvider } from './provider.js'

// edge-tts (spec 9.3) through its Python command line. The service is Microsoft Edge's
// read-aloud, reached unofficially: it can refuse or change without notice, and the right to
// publish its audio is not settled, so the provider is marked draftOnly.

const TIMEOUT_MS = 60_000

interface Ran {
  code: number | null
  stderr: string
  missing: boolean
  timedOut: boolean
}

function run(command: string, args: string[]): Promise<Ran> {
  return new Promise((done) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, TIMEOUT_MS)
    child.stderr.setEncoding('utf8').on('data', (s: string) => (stderr += s))
    child.on('error', (e) => {
      clearTimeout(timer)
      done({ code: null, stderr: e.message, missing: true, timedOut })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      done({ code, stderr, missing: false, timedOut })
    })
  })
}

/** What went wrong, in words the user can act on; the last line of stderr is kept. */
export function edgeProblem(r: Ran): string {
  const last = r.stderr.trim().split(/\r?\n/).at(-1) ?? ''
  if (r.missing || /No module named/.test(r.stderr)) {
    return 'edge-tts is not installed. Run: python -m pip install edge-tts'
  }
  if (r.timedOut) {
    return 'the edge-tts service did not answer within 60 seconds. Check the connection and try again.'
  }
  if (/\b403\b/.test(r.stderr)) {
    return `the edge-tts service refused the request (403). Try again later, or update it: python -m pip install -U edge-tts. (${last})`
  }
  if (/NoAudioReceived/.test(r.stderr)) {
    return 'the edge-tts service sent no sound for this text and voice. Check the text is in a language the voice speaks.'
  }
  if (/getaddrinfo|Cannot connect|ClientConnector/.test(r.stderr)) {
    return `the edge-tts service cannot be reached. Check the internet connection. (${last})`
  }
  return `edge-tts failed. (${last || `exit code ${r.code}`})`
}

/** 1.1 -> "+10%", 0.9 -> "-10%". */
export function edgeRate(speed: number): string {
  const pct = Math.round((speed - 1) * 100)
  return `${pct < 0 ? '-' : '+'}${Math.abs(pct)}%`
}

export function edgeProvider(): VoiceProvider {
  const list = JSON.parse(readFileSync(join(assetsDir(), 'voices', 'edge-tts.json'), 'utf8')) as {
    draftOnly: boolean
    voices: Voice[]
  }
  return {
    name: 'edge-tts',
    draftOnly: list.draftOnly,
    voices: list.voices,
    async synthesize({ text, voice, speed }, file) {
      const tmp = mkdtempSync(join(tmpdir(), 'oratostudio-voice-'))
      try {
        // The text goes by file: no quoting, no command-line length limit.
        const textFile = join(tmp, 'text.txt')
        const mp3 = join(tmp, 'voice.mp3')
        writeFileSync(textFile, text, 'utf8')
        const python = process.platform === 'win32' ? 'python' : 'python3'
        const said = await run(python, [
          '-m',
          'edge_tts',
          `--file=${textFile}`,
          `--voice=${voice}`,
          `--rate=${edgeRate(speed)}`,
          `--write-media=${mp3}`,
          `--write-subtitles=${join(tmp, 'voice.srt')}`,
        ])
        const size = statSync(mp3, { throwIfNoEntry: false })?.size ?? 0
        if (said.code !== 0 || size === 0) throw new Error(edgeProblem(said))
        const converted = await run(findFfmpeg().path, [
          '-v',
          'error',
          '-y',
          '-i',
          mp3,
          '-ac',
          '1',
          '-ar',
          '48000',
          '-c:a',
          'pcm_s16le',
          file,
        ])
        if (converted.code !== 0) {
          throw new Error(`ffmpeg could not convert the voice to WAV. (${converted.stderr.trim()})`)
        }
      } finally {
        rmSync(tmp, { recursive: true, force: true })
      }
    },
  }
}
