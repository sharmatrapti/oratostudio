// WP 0.4 proof as a test: probe prints JSON; each rung either produces an MP4 that ffprobe
// reports as H.264 at the requested fps and frame count, or names why it is unavailable;
// at least one rung produces the file. Needs Chrome and ffmpeg.
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resolvedDemoScene } from '../src/demoScene.js'
import { findFfprobe } from '../src/ffmpeg.js'
import { renderThroughRung } from '../src/ladder.js'
import { probeMedia } from '../src/mediaInfo.js'
import { runProbe, type HostProbeResult } from '../src/probe.js'
import { openSession, type RenderSession } from '../src/session.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const outDir = join(repoRoot, 'fixtures', 'out', 'e2e')
const SECONDS = 2
const FPS = 30
const WIDTH = 1920
const HEIGHT = 1080

let session: RenderSession
let probe: HostProbeResult
const produced: number[] = []

beforeAll(async () => {
  execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
  mkdirSync(outDir, { recursive: true })
  session = await openSession()
  await session.load(resolvedDemoScene({ width: WIDTH, height: HEIGHT, duration: SECONDS }))
  probe = await runProbe(session)
  console.log('probe:', JSON.stringify(probe, null, 2))
})

afterAll(async () => {
  await session?.close()
})

describe('encode ladder', () => {
  it('probe reports a WebGL renderer, Chrome version and ffmpeg', () => {
    expect(probe.browser.webglRenderer.length).toBeGreaterThan(0)
    expect(probe.browser.chromeVersion).toMatch(/^\d+\./)
    expect(probe.ffmpeg.version).toContain('ffmpeg version')
    expect([1, 2, 3]).toContain(probe.defaultRung)
  })

  for (const rung of [1, 2, 3] as const) {
    it(`rung ${rung} produces a valid MP4 or names why not`, async () => {
      const out = join(outDir, `rung${rung}.mp4`)
      const outcome = await renderThroughRung(session, rung, {
        out,
        width: WIDTH,
        height: HEIGHT,
        fps: FPS,
        seconds: SECONDS,
        probe,
      })
      if (!outcome.ok) {
        console.log(`rung ${rung} unavailable: ${outcome.reason}`)
        expect(outcome.reason.length).toBeGreaterThan(0)
        return
      }
      produced.push(rung)
      console.log(
        `rung ${rung}: ${outcome.frames} frames in ${Math.round(outcome.ms)} ms ` +
          `(${(SECONDS / (outcome.ms / 1000)).toFixed(2)}x real time), ${outcome.detail}`,
      )
      expect(existsSync(out)).toBe(true)
      const info = probeMedia(findFfprobe().path, out)
      expect(info.video?.codec).toBe('h264')
      expect(info.video?.width).toBe(WIDTH)
      expect(info.video?.height).toBe(HEIGHT)
      expect(info.video?.fps).toBe(FPS)
      expect(info.video?.frames).toBe(SECONDS * FPS)
    })
  }

  it('at least one rung produced a file', () => {
    expect(produced.length).toBeGreaterThan(0)
  })
})
