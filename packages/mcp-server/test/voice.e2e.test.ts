// WP 4.1 live proof: one real clip from edge-tts. It needs the internet and sends the test
// sentence to the service, so it runs only when asked: ORATO_LIVE_VOICE=1 pnpm test:e2e voice
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { edgeProvider, MockHost, probeFile } from '../src/index.js'
import { connect, makeFixtureProject } from './harness.js'

it.runIf(process.env.ORATO_LIVE_VOICE)(
  'edge-tts makes a clip whose length matches ffprobe, and a title ends with it',
  async () => {
    const dir = makeFixtureProject('oratostudio-live-voice-')
    const h = await connect(new MockHost(), { voices: [edgeProvider()] })
    try {
      await h.call('project_open', { path: dir })
      const r = await h.call('voice_generate', { text: 'This is a short test.', voice: 'ava' })
      expect(r.ok, r.text).toBe(true)
      const { duration } = (r.json!.asset as { meta: { duration: number } }).meta
      expect(duration).toBeGreaterThan(0.8)
      expect(duration).toBeLessThan(6)
      const probed = probeFile(join(dir, 'media', 'vo1.wav'))
      expect(probed.kind).toBe('audio')
      expect(probed.meta.duration).toBeCloseTo(duration, 2)
      await h.call('element_add', {
        element: { type: 'audio', id: 'say', asset: 'vo1', timeline: { start: 0 } },
      })
      const title = await h.call('element_add', {
        element: {
          type: 'text',
          text: 'Test',
          timeline: { start: 'with say', duration: 'match say' },
          placement: { slot: 'lower-third' },
        },
      })
      expect(title.ok, title.text).toBe(true)
      expect(title.json!.end as number).toBeCloseTo(duration, 2)
    } finally {
      await h.close()
    }
  },
)
