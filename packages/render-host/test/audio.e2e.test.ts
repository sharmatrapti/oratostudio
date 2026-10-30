// WP 1.5 proof: a final render through the ladder carries one video and one audio stream of
// equal duration (within one frame); a fixture of two overlapping clips with fades mixes to a
// stored EBU R128 loudness (within 1 LU), raw and normalised; a video with sound is mixed in;
// stems are reused on the next render; WebM output takes Opus. Needs Chrome and ffmpeg.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveScene, validateScene, type SceneInput } from '@oratostudio/scene-schema'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  ALPHABOX,
  AUDIO_FIXTURES,
  ensureAudioFixtures,
  ensureGeneratedClips,
} from '../../../scripts/fixture-clips.mjs'
import { measureLoudness, mixStems } from '../src/audio/mix.js'
import { muxAudio } from '../src/audio/mux.js'
import { audioSources, ensureStem } from '../src/audio/stems.js'
import { findFfmpeg, findFfprobe } from '../src/ffmpeg.js'
import { hasAudioStream } from '../src/mediaInfo.js'
import { runProbe, type HostProbeResult } from '../src/probe.js'
import { renderVideo } from '../src/renderVideo.js'
import { assetsDir, openSession, type RenderSession } from '../src/session.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const fixtures = join(repoRoot, 'fixtures')
const project = join(fixtures, 'out', 'audio-project')
const storedFile = join(fixtures, 'audio', 'loudness.json')
const UPDATE = process.env.UPDATE_GOLDEN === '1'
const ffmpeg = findFfmpeg().path
const ffprobe = findFfprobe().path

let session: RenderSession
let probe: HostProbeResult

interface StreamInfo {
  codec_type: string
  codec_name: string
  duration?: string
}

function streams(file: string): StreamInfo[] {
  const r = spawnSync(
    ffprobe,
    ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,duration', '-of', 'json', file],
    { encoding: 'utf8', windowsHide: true },
  )
  expect(r.status, r.stderr).toBe(0)
  return (JSON.parse(r.stdout) as { streams: StreamInfo[] }).streams
}

const T = { start: 0, duration: 'until end' }

/** Two overlapping tones with fades on the project timeline, plus a video with sound. */
function audioScene(withVideo: boolean) {
  const scene: SceneInput = {
    version: 1,
    settings: { aspect: '16:9', width: 640, height: 360, fps: 30 },
    assets: [
      { id: 'tone440', kind: 'audio', src: 'media/tone440.wav', meta: { duration: 3 } },
      { id: 'tone660', kind: 'audio', src: 'media/tone660.wav', meta: { duration: 3 } },
      {
        id: 'beep',
        kind: 'video',
        src: 'media/beep.mp4',
        meta: { width: 640, height: 360, duration: 2 },
      },
    ],
    scenes: [
      {
        id: 's1',
        duration: 4,
        elements: [
          {
            id: 't1',
            type: 'text',
            text: 'Audio',
            role: 'title',
            timeline: T,
            placement: { slot: 'title-top' },
          },
          ...(withVideo
            ? [
                {
                  id: 'v1',
                  type: 'video' as const,
                  asset: 'beep',
                  volume: 0.3,
                  timeline: { start: 2, duration: 2 },
                  placement: { slot: 'split-right' as const },
                },
              ]
            : []),
        ],
      },
    ],
    audio: [
      {
        id: 'a1',
        type: 'audio',
        asset: 'tone440',
        volume: 0.5,
        fadeIn: 0.5,
        fadeOut: 0.5,
        timeline: { start: 0, duration: 2.5 },
      },
      {
        id: 'a2',
        type: 'audio',
        asset: 'tone660',
        volume: 0.4,
        fadeIn: 0.3,
        fadeOut: 0.8,
        timeline: { start: 1.5, duration: 2 },
      },
    ],
  }
  return validateScene(scene)
}

beforeAll(async () => {
  const gen = join(fixtures, 'media', 'gen')
  ensureAudioFixtures(gen)
  ensureGeneratedClips(gen)
  rmSync(project, { recursive: true, force: true })
  mkdirSync(join(project, 'media'), { recursive: true })
  for (const f of Object.values(AUDIO_FIXTURES))
    copyFileSync(join(gen, f.file), join(project, 'media', f.file))
  session = await openSession({ projectDir: project })
  probe = await runProbe(session)
})

afterAll(async () => {
  await session?.close()
})

describe('mix loudness (EBU R128)', () => {
  it('two overlapping clips with fades match the stored measurement within 1 LU', async () => {
    const resolved = resolveScene(audioScene(false))
    const sources = audioSources(resolved, project, assetsDir(), (f) => hasAudioStream(ffprobe, f))
    expect(sources.map((s) => s.id)).toEqual(['a1', 'a2'])
    const stemsDir = join(project, 'renders', 'stems')
    const stems = await Promise.all(sources.map((s) => ensureStem(ffmpeg, s, stemsDir)))
    const measured: Record<string, { integrated: number; range: number; truePeak: number }> = {}
    for (const normalize of [false, true]) {
      const out = join(project, `mix-${normalize ? 'final' : 'draft'}.flac`)
      await mixStems(ffmpeg, stems, resolved.duration, normalize, out)
      const s = streams(out)
      expect(Number(s[0]!.duration)).toBeCloseTo(4, 2)
      measured[normalize ? 'final' : 'draft'] = await measureLoudness(ffmpeg, out)
    }
    console.log('loudness:', JSON.stringify(measured))
    if (UPDATE || !existsSync(storedFile)) {
      mkdirSync(dirname(storedFile), { recursive: true })
      writeFileSync(
        storedFile,
        JSON.stringify(
          { note: 'audio.e2e.test.ts mix fixture, ffmpeg ebur128', ...measured },
          null,
          2,
        ) + '\n',
      )
      console.log(`stored: ${storedFile}`)
    }
    const stored = JSON.parse(readFileSync(storedFile, 'utf8')) as typeof measured
    for (const k of ['draft', 'final'] as const) {
      expect(
        Math.abs(measured[k]!.integrated - stored[k]!.integrated),
        `${k} integrated`,
      ).toBeLessThanOrEqual(1)
      expect(Math.abs(measured[k]!.range - stored[k]!.range), `${k} range`).toBeLessThanOrEqual(1)
    }
    // Final is normalised towards -23 LUFS; the raw draft mix is not.
    expect(Math.abs(measured.final!.integrated + 23)).toBeLessThan(
      Math.abs(measured.draft!.integrated + 23),
    )
    expect(measured.final!.truePeak).toBeLessThanOrEqual(-1)
  })
})

describe('render_video with audio', () => {
  it('a final render has one video and one audio stream of equal duration', async () => {
    const out = join(project, 'renders', 'final-0001.mp4')
    const result = await renderVideo(session, {
      scene: audioScene(true),
      out,
      quality: 'final',
      probe,
      projectDir: project,
    })
    expect(result.outcome.ok).toBe(true)
    expect(result.warnings).toEqual([])
    expect(result.file).toBe(out)
    expect(result.audio).toMatchObject({ sources: 3, normalized: true })
    console.log('audio report:', JSON.stringify(result.audio))
    const s = streams(out)
    const v = s.filter((x) => x.codec_type === 'video')
    const a = s.filter((x) => x.codec_type === 'audio')
    expect(v).toHaveLength(1)
    expect(a).toHaveLength(1)
    expect(a[0]!.codec_name).toBe('aac')
    const frame = 1 / result.fps
    console.log('durations: video', v[0]!.duration, 'audio', a[0]!.duration)
    expect(Math.abs(Number(v[0]!.duration) - Number(a[0]!.duration))).toBeLessThanOrEqual(frame)
    expect(Math.abs(Number(v[0]!.duration) - 4)).toBeLessThanOrEqual(frame)
    expect(existsSync(out.replace('.mp4', '.noaudio.part.mp4'))).toBe(false)
    expect(existsSync(out.replace('.mp4', '.part.mp4'))).toBe(false)
  })

  it('the next render reuses every stem; a draft is not normalised', async () => {
    const out = join(project, 'renders', 'draft-0001.mp4')
    const result = await renderVideo(session, {
      scene: audioScene(true),
      out,
      quality: 'draft',
      probe,
      projectDir: project,
    })
    expect(result.audio).toMatchObject({ sources: 3, cachedStems: 3, normalized: false })
    expect(streams(out).filter((x) => x.codec_type === 'audio')).toHaveLength(1)
  })

  it('a scene without sound renders video only, with no warning', async () => {
    const silent = validateScene({ ...audioScene(false), audio: [] })
    const out = join(project, 'renders', 'draft-0002.mp4')
    const result = await renderVideo(session, {
      scene: silent,
      out,
      quality: 'draft',
      probe,
      projectDir: project,
    })
    expect(result.audio).toBeNull()
    expect(result.warnings).toEqual([])
    expect(streams(out).map((x) => x.codec_type)).toEqual(['video'])
  })
})

describe('WebM mux', () => {
  it('copies VP9 alpha video and encodes the mix as Opus', async () => {
    const mix = join(project, 'mix-draft.flac')
    const out = join(project, 'alpha-with-sound.webm')
    await muxAudio(ffmpeg, join(fixtures, 'media', 'gen', 'alphabox.webm'), mix, out)
    const s = streams(out)
    expect(s.map((x) => [x.codec_type, x.codec_name])).toEqual([
      ['video', 'vp9'],
      ['audio', 'opus'],
    ])
    expect(ALPHABOX.seconds).toBe(2)
  })
})
