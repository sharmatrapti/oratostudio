// WP 4.1 proof, offline: voice_generate against a stand-in provider (spec 6.1, 9.3). The live
// edge-tts clip is in voice.e2e.test.ts.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { edgeProblem, edgeProvider, edgeRate, MockHost, wavDuration } from '../src/index.js'
import { catalogueDir, connect, fakeVoices, makeFixtureProject, silentWav } from './harness.js'

const open: Awaited<ReturnType<typeof connect>>[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.close()
})

async function setup() {
  const dir = makeFixtureProject('oratostudio-voice-')
  const voices = fakeVoices()
  const h = await connect(new MockHost(), { charactersDir: catalogueDir(dir), voices: [voices] })
  open.push(h)
  expect((await h.call('project_open', { path: dir })).ok).toBe(true)
  return { dir, voices, h, scene: () => readFileSync(join(dir, 'scene.json'), 'utf8') }
}

const HELLO = { text: 'Hi, I am Nikki.', voice: 'ava' }

describe('voice_generate', () => {
  it('writes the WAV, adds the asset with its duration, and marks a draft-only voice', async () => {
    const { h, dir, voices, scene } = await setup()
    const r = await h.call('voice_generate', { ...HELLO, speed: 1.1 })
    expect(r.ok, r.text).toBe(true)
    const asset = { id: 'vo1', kind: 'audio', src: 'media/vo1.wav', meta: { duration: 1.5 } }
    expect(r.json).toMatchObject({ asset, reused: false, note: expect.stringMatching(/drafts/) })
    expect(JSON.parse(scene()).assets).toContainEqual(asset)
    expect(voices.requests).toEqual([
      { text: 'Hi, I am Nikki.', voice: 'en-US-AvaNeural', speed: 1.1 },
    ])
    expect(wavDuration(readFileSync(join(dir, 'media', 'vo1.wav')))).toBe(1.5)
  })

  it('a title timed "match" to the placed voice starts and ends with it', async () => {
    const { h } = await setup()
    const added = await h.call('voice_generate', HELLO)
    expect(added.ok, added.text).toBe(true)
    const audio = await h.call('element_add', {
      element: { type: 'audio', id: 'say', asset: 'vo1', timeline: { start: 0.5 } },
    })
    expect(audio.ok, audio.text).toBe(true)
    const title = await h.call('element_add', {
      element: {
        type: 'text',
        id: 'line',
        text: 'Nikki',
        timeline: { start: 'match say', duration: 'match say' },
        placement: { slot: 'lower-third' },
      },
    })
    expect(title.ok, title.text).toBe(true)
    expect(title.json).toMatchObject({ start: 0.5, end: 2 })
  })

  it('the same words, voice and speed never ask the provider twice, also after an undo', async () => {
    const { h, voices, scene } = await setup()
    await h.call('voice_generate', HELLO)
    const before = scene()
    const again = await h.call('voice_generate', HELLO)
    expect(again.json).toMatchObject({ asset: { id: 'vo1' }, reused: true })
    expect(scene()).toBe(before)

    expect((await h.call('history', { action: 'undo' })).ok).toBe(true)
    const back = await h.call('voice_generate', HELLO)
    expect(back.json).toMatchObject({ asset: { id: 'vo1' }, reused: true })
    expect(scene()).toBe(before)

    const copy = await h.call('voice_generate', { ...HELLO, id: 'intro' })
    expect(copy.json).toMatchObject({
      asset: { id: 'intro', src: 'media/intro.wav' },
      reused: true,
    })
    expect(voices.requests).toHaveLength(1)

    const slower = await h.call('voice_generate', { ...HELLO, speed: 0.9 })
    expect(slower.json).toMatchObject({ asset: { id: 'vo2' }, reused: false })
    expect(voices.requests).toHaveLength(2)
  })

  it('a provider failure is reported and leaves the project as it was', async () => {
    const { h, dir, voices, scene } = await setup()
    const before = scene()
    const files = readdirSync(join(dir, 'media')).sort()
    voices.fail = 'the service cannot be reached.'
    const r = await h.call('voice_generate', HELLO)
    expect(r.ok).toBe(false)
    expect(r.text).toBe('voice: the service cannot be reached.')
    expect(scene()).toBe(before)
    expect(readdirSync(join(dir, 'media')).sort()).toEqual(files)
  })

  it('refuses a bad speed, empty text, a used id and an id that is a path', async () => {
    const { h, dir, voices } = await setup()
    const refused = async (args: object, message: RegExp) => {
      const r = await h.call('voice_generate', { ...HELLO, ...args })
      expect(r.ok).toBe(false)
      expect(r.text).toMatch(message)
    }
    await refused({ speed: 3 }, /speed: 3 is outside 0\.5 to 2\. Nearest: 2/)
    await refused({ text: '  ' }, /text: there is nothing to say/)
    await refused({ id: 'title' }, /id: "title" is already used/)
    await refused({ id: 'voice' }, /already (used|exists)/)
    await refused({ id: '../out' }, /id: "\.\.\/out" is not an id/)
    await refused(
      { provider: 'fakee' },
      /provider: "fakee" is not a provider\. Did you mean "fake"/,
    )
    expect(voices.requests).toHaveLength(0)
    expect(existsSync(join(dir, 'out.wav'))).toBe(false)
  })

  it('assets://voices lists the voices by provider; the guide names the dialogue rule', async () => {
    const { h } = await setup()
    const read = async (uri: string) =>
      ((await h.client.readResource({ uri })).contents[0] as { text: string }).text
    const list = JSON.parse(await read('assets://voices'))
    expect(list).toMatchObject([{ provider: 'fake', draftOnly: true }])
    expect(list[0].voices[0]).toMatchObject({ name: 'ava', locale: 'en-US' })
    expect(await read('style://guide')).toMatch(/talk, wave, point, present, shrug\. Never idle/)
  })
})

describe('edge-tts, without the service', () => {
  it('lists named voices once each', () => {
    const p = edgeProvider()
    expect(p.draftOnly).toBe(true)
    expect(new Set(p.voices.map((v) => v.name)).size).toBe(p.voices.length)
    for (const name of ['ava', 'emma', 'jenny', 'neerja-expressive', 'swara'])
      expect(p.voices.map((v) => v.name)).toContain(name)
  })

  it('writes speeds as the service wants them', () => {
    expect([1, 1.1, 0.9, 0.5, 2].map(edgeRate)).toEqual(['+0%', '+10%', '-10%', '-50%', '+100%'])
  })

  it('says what to do about each kind of failure', () => {
    const ran = { code: 1, stderr: '', missing: false, timedOut: false }
    expect(edgeProblem({ ...ran, missing: true })).toMatch(/not installed.*pip install/)
    expect(edgeProblem({ ...ran, stderr: 'No module named edge_tts' })).toMatch(/not installed/)
    expect(edgeProblem({ ...ran, timedOut: true })).toMatch(/did not answer/)
    expect(edgeProblem({ ...ran, stderr: "403, message='Invalid'" })).toMatch(/refused/)
    expect(edgeProblem({ ...ran, stderr: 'NoAudioReceived' })).toMatch(/no sound/)
    expect(edgeProblem({ ...ran, stderr: 'Cannot connect to host' })).toMatch(/internet/)
  })
})

describe('wavDuration', () => {
  it('reads the length and refuses what is not a WAV', () => {
    expect(wavDuration(silentWav(2.5))).toBe(2.5)
    expect(() => wavDuration(Buffer.from('ID3 not a wav file'))).toThrow(/not a WAV/)
    expect(() => wavDuration(silentWav(1).subarray(0, 36))).toThrow(/no sound data/)
  })
})
