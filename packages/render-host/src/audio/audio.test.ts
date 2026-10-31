import { join } from 'node:path'
import { resolveScene, validateScene } from '@oratostudio/scene-schema'
import { describe, expect, it } from 'vitest'
import { loudnormPass2, mixArgs, parseLoudnorm } from './mix.js'
import { muxArgs } from './mux.js'
import { audioSources, stemArgs, stemKey, type AudioSource } from './stems.js'

const base: AudioSource = {
  id: 'a1',
  kind: 'audio',
  file: 'C:/p/media/voice.wav',
  start: 2,
  end: 5,
  trimStart: 0,
  trimEnd: null,
  loop: false,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
  speed: 1,
}

const filterOf = (args: string[]) => args[args.indexOf('-af') + 1]!

describe('stem arguments (spec 8.4)', () => {
  it('a plain source is resampled and fitted to exactly its window', () => {
    const args = stemArgs(base, 'out.flac')
    expect(filterOf(args)).toBe(
      'asetpts=PTS-STARTPTS,aresample=48000,apad=whole_dur=3,atrim=end=3,asetpts=PTS-STARTPTS',
    )
    expect(args.slice(-7)).toEqual(['-ac', '2', '-ar', '48000', '-c:a', 'flac', 'out.flac'])
  })
  it('trim, speed, volume and fades in that order, the fade-out ending at the window end', () => {
    const f = filterOf(
      stemArgs(
        { ...base, trimStart: 1, trimEnd: 4, speed: 0.25, volume: 0.5, fadeIn: 0.5, fadeOut: 1 },
        'o.flac',
      ),
    )
    expect(f).toBe(
      [
        'atrim=start=1:end=4',
        'asetpts=PTS-STARTPTS',
        'aresample=48000',
        'atempo=0.5',
        'atempo=0.5',
        'volume=0.5',
        'apad=whole_dur=3',
        'atrim=end=3',
        'asetpts=PTS-STARTPTS',
        'afade=t=in:st=0:d=0.5',
        'afade=t=out:st=2:d=1',
      ].join(','),
    )
  })
  it('a looping video repeats its trimmed segment to fill the window', () => {
    const f = filterOf(stemArgs({ ...base, kind: 'video', loop: true, trimStart: 0.5 }, 'o.flac'))
    expect(f).toContain('atrim=start=0.5,')
    expect(f).toContain('aloop=loop=-1:size=2147483647')
  })
  it('the cache key ignores id and position but not the sound', () => {
    expect(stemKey({ ...base, id: 'other', start: 10, end: 13 })).toBe(stemKey(base))
    expect(stemKey({ ...base, volume: 0.8 })).not.toBe(stemKey(base))
    expect(stemKey({ ...base, end: 6 })).not.toBe(stemKey(base))
  })
})

describe('mix arguments', () => {
  const stems = [
    { file: 'a.flac', start: 0 },
    { file: 'b.flac', start: 1.25 },
  ]
  it('delays every stem to its start and sums without normalising levels', () => {
    const args = mixArgs(stems, 4, 'mix.flac')
    const graph = args[args.indexOf('-filter_complex') + 1]!
    expect(graph).toBe(
      '[0:a]adelay=delays=0:all=1[d0];[1:a]adelay=delays=1250:all=1[d1];' +
        '[d0][d1]amix=inputs=2:duration=longest:normalize=0,apad=whole_dur=4,atrim=end=4,aresample=48000[mix]',
    )
  })
  it('final renders normalise in a second, linear loudnorm pass with the measured values', () => {
    const m = parseLoudnorm(
      [
        'noise',
        '[Parsed_loudnorm_0 @ 0x1]',
        '{',
        '\t"input_i" : "-31.40",',
        '\t"input_tp" : "-9.10",',
        '\t"input_lra" : "9.30",',
        '\t"input_thresh" : "-42.00",',
        '\t"target_offset" : "0.25"',
        '}',
      ].join('\n'),
    )
    expect(loudnormPass2(m)).toBe(
      'loudnorm=I=-23:TP=-2:LRA=11:measured_I=-31.40:measured_TP=-9.10:measured_LRA=9.30:' +
        'measured_thresh=-42.00:offset=0.25:linear=true',
    )
    expect(loudnormPass2({ ...m, input_lra: '3.0' })).toContain('LRA=7:')
  })
})

describe('mux arguments', () => {
  it('copies the video and encodes AAC into MP4, Opus into WebM', () => {
    const mp4 = muxArgs('v.mp4', 'm.flac', 'out.mp4')
    expect(mp4).toEqual(expect.arrayContaining(['-c:v', 'copy', '-c:a', 'aac', '+faststart']))
    expect(mp4).not.toContain('-shortest')
    const webm = muxArgs('v.webm', 'm.flac', 'out.webm')
    expect(webm).toEqual(expect.arrayContaining(['-c:a', 'libopus']))
  })
})

describe('audioSources', () => {
  const scene = validateScene({
    version: 1,
    settings: { aspect: '16:9' },
    assets: [
      { id: 'voice', kind: 'audio', src: 'media/voice.wav', meta: { duration: 5 } },
      { id: 'sting', kind: 'audio', src: 'assets://sfx/sting.wav', meta: { duration: 1 } },
      {
        id: 'clip',
        kind: 'video',
        src: 'media/clip.mp4',
        meta: { width: 640, height: 360, duration: 2 },
      },
      {
        id: 'mute',
        kind: 'video',
        src: 'media/mute.mp4',
        meta: { width: 640, height: 360, duration: 2 },
      },
    ],
    scenes: [
      { id: 's1', duration: 3, elements: [] },
      {
        id: 's2',
        duration: 3,
        elements: [
          {
            id: 'sfx',
            type: 'audio',
            asset: 'sting',
            timeline: { start: 0.5 },
            volume: 0.7,
            fadeOut: 0.2,
          },
          {
            id: 'v1',
            type: 'video',
            asset: 'clip',
            loop: true,
            timeline: { start: 1, duration: 2 },
            placement: { slot: 'split-left' },
          },
          {
            id: 'v2',
            type: 'video',
            asset: 'mute',
            timeline: { start: 0 },
            placement: { slot: 'split-right' },
          },
          {
            id: 'v3',
            type: 'video',
            asset: 'clip',
            volume: 0,
            timeline: { start: 0 },
            placement: { slot: 'corner-tl' },
          },
        ],
      },
    ],
    audio: [{ id: 'vo', type: 'audio', asset: 'voice', timeline: { start: 0.5 } }],
  })
  const resolved = resolveScene(scene)
  const sources = audioSources(resolved, 'C:/proj', 'C:/assets', (f) => !f.includes('mute'))

  it('collects project audio, scene audio on the global timeline, and videos with sound', () => {
    expect(sources.map((s) => [s.id, s.kind, s.start, s.end])).toEqual([
      ['vo', 'audio', 0.5, 5.5],
      ['sfx', 'audio', 3.5, 4.5],
      ['v1', 'video', 4, 6],
    ])
  })
  it('resolves project and bundled asset paths and carries the element settings', () => {
    expect(sources[0]!.file).toBe(join('C:/proj', 'media/voice.wav'))
    expect(sources[1]!.file).toBe(join('C:/assets', 'sfx/sting.wav'))
    expect(sources[1]).toMatchObject({ volume: 0.7, fadeOut: 0.2 })
    expect(sources[2]).toMatchObject({ loop: true, volume: 1 })
  })
})
