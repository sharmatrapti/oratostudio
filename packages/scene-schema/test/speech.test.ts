// WP 4.3 proof, the pure half (D18, spec 9.3): speech found in samples, the frame chosen from
// it, and the rule that a speaking character plays only actions it can speak in.
import { describe, expect, it } from 'vitest'
import {
  findSpeech,
  resolveScene,
  spriteFrameAt,
  validateScene,
  type SceneInput,
} from '../src/index.js'

const RATE = 16000

/** A 200 Hz tone at the given level in each [from, to, level], silence elsewhere. */
function tone(seconds: number, parts: [number, number, number][]): Float32Array {
  const s = new Float32Array(Math.round(seconds * RATE))
  for (const [from, to, level] of parts)
    for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i++)
      s[i] = level * Math.sin((2 * Math.PI * 200 * i) / RATE)
  return s
}

describe('findSpeech', () => {
  it('finds each phrase, bridges a short gap and drops a click', () => {
    const s = tone(4, [
      [0.5, 1, 0.5],
      [1.08, 1.5, 0.4],
      [2.2, 3, 0.5],
      [3.5, 3.52, 0.5],
    ])
    expect(findSpeech(s, RATE)).toEqual([
      [0.5, 1.5],
      [2.2, 3],
    ])
  })

  it('hears a quiet recording, and nothing in silence, hiss under it or an empty file', () => {
    expect(findSpeech(tone(1, [[0.2, 0.8, 0.02]]), RATE)).toEqual([[0.2, 0.8]])
    expect(
      findSpeech(
        tone(1, [
          [0, 1, 0.001],
          [0.3, 0.6, 0.5],
        ]),
        RATE,
      ),
    ).toEqual([[0.3, 0.6]])
    expect(findSpeech(new Float32Array(RATE), RATE)).toEqual([])
    expect(findSpeech(new Float32Array(0), RATE)).toEqual([])
  })
})

// talk is drawn talking and has both versions; wave is drawn with a still mouth and has one.
const actions = {
  idle: { start: 0, end: 1, default: true },
  talk: { start: 1, end: 2, speech: { moving: 3, still: 4 } },
  wave: { start: 2, end: 3, speech: { moving: 5 } },
}

function scene(character: object, audio: object = {}): SceneInput {
  return {
    version: 1,
    settings: { aspect: '16:9', fps: 30 },
    assets: [
      {
        id: 'n',
        kind: 'character2d',
        src: 'n.webm',
        meta: { width: 100, height: 100, fps: 30, actions },
      },
      {
        id: 'vo',
        kind: 'audio',
        src: 'vo.wav',
        meta: {
          duration: 3,
          speech: [
            [0.2, 1],
            [1.5, 2],
          ],
        },
      },
    ],
    scenes: [
      {
        id: 's1',
        duration: 4,
        elements: [
          { id: 'say', type: 'audio', asset: 'vo', timeline: { start: 0.5 }, ...audio },
          {
            id: 'c',
            type: 'character2d',
            asset: 'n',
            actions: [{ name: 'talk' }],
            lipsync: 'say',
            timeline: { start: 0, duration: 'until end' },
            placement: { slot: 'character-left' },
            ...character,
          },
        ],
      },
    ],
  } as SceneInput
}

const sprite = (character: object = {}, audio: object = {}) =>
  resolveScene(validateScene(scene(character, audio))).scenes[0]!.elements.find(
    (e) => e.id === 'c',
  )!.sprite!

describe('lipsync picks the frame', () => {
  it('moves the mouth in exactly the frames the voice is heard, on the same body frame', () => {
    const s = sprite()
    expect(s.speech).toEqual([
      [0.7, 1.5],
      [2, 2.5],
    ])
    for (let i = 0; i < 120; i++) {
      const t = (i + 0.5) / 30
      const heard = (t >= 0.7 && t < 1.5) || (t >= 2 && t < 2.5)
      expect(spriteFrameAt(s, i / 30)!.frame, `frame ${i}`).toBe((heard ? 90 : 120) + (i % 30))
    }
  })

  it('an action drawn with a still mouth is used as it is in the pauses', () => {
    const s = sprite({ actions: [{ name: 'wave' }] })
    expect(spriteFrameAt(s, 0)!.frame).toBe(60)
    expect(spriteFrameAt(s, 1)!.frame).toBe(150)
  })

  it('without lipsync the action plays as drawn', () => {
    const s = sprite({ lipsync: undefined })
    expect(s.speech).toBeUndefined()
    expect(spriteFrameAt(s, 1)!.frame).toBe(30)
  })

  it('follows a character that starts later, a trimmed voice and a faster one', () => {
    expect(sprite({ timeline: { start: 1, duration: 1.2 } }).speech).toEqual([
      [0, 0.5],
      [1, 1.2],
    ])
    expect(sprite({}, { trim: { start: 0.5, end: 1.8 } }).speech).toEqual([
      [0.5, 1],
      [1.5, 1.8],
    ])
    expect(sprite({}, { speed: 2 }).speech).toEqual([
      [0.6, 1],
      [1.25, 1.5],
    ])
  })
})

describe('the dialogue rule', () => {
  it('refuses idle under lipsync and names the actions that can speak', () => {
    expect(() => validateScene(scene({ actions: [{ name: 'talk' }, { name: 'idle' }] }))).toThrow(
      /actions\[1\]\.name: "n" cannot speak in "idle"\. With lipsync use: talk, wave\./,
    )
    expect(() =>
      validateScene(scene({ actions: [{ name: 'idle' }], lipsync: undefined })),
    ).not.toThrow()
  })

  it('refuses a lipsync that is not an audio element', () => {
    expect(() => sprite({ lipsync: 'c' })).toThrow(/lipsync: "c" is not an audio element/)
  })
})
