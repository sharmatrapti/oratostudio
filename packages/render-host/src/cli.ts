#!/usr/bin/env node
// Dev CLI (WP 0.4 / 0.5, scene loading from WP 1.0):
//   render-host probe [--out <dir>]
//   render-host demo --rung 1|2|3 [--seconds 5] [--width 1920] [--height 1080] [--fps 30] [--out <file>]
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { resolvedDemoScene } from './demoScene.js'
import { findFfprobe } from './ffmpeg.js'
import { renderThroughRung } from './ladder.js'
import { probeMedia } from './mediaInfo.js'
import { runProbe, writeProbe } from './probe.js'
import { openSession } from './session.js'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    rung: { type: 'string' },
    seconds: { type: 'string', default: '5' },
    width: { type: 'string', default: '1920' },
    height: { type: 'string', default: '1080' },
    fps: { type: 'string', default: '30' },
    out: { type: 'string' },
    mode: { type: 'string' },
  },
})

const command = positionals[0]
const mode = values.mode === 'headed-offscreen' ? 'headed-offscreen' : undefined

async function main(): Promise<number> {
  if (command === 'probe') {
    const outDir = resolve(values.out ?? 'fixtures/out')
    const session = await openSession(mode ? { mode } : {})
    try {
      await session.load(resolvedDemoScene())
      const result = await runProbe(session)
      const file = writeProbe(result, outDir)
      console.log(JSON.stringify(result, null, 2))
      console.error(`written to ${file}`)
      return 0
    } finally {
      await session.close()
    }
  }

  if (command === 'demo') {
    const rung = Number(values.rung)
    if (![1, 2, 3].includes(rung)) {
      console.error('demo needs --rung 1|2|3')
      return 2
    }
    const seconds = Number(values.seconds)
    const width = Number(values.width)
    const height = Number(values.height)
    const fps = Number(values.fps)
    const out = resolve(values.out ?? `fixtures/out/demo-rung${rung}.mp4`)
    mkdirSync(dirname(out), { recursive: true })

    const session = await openSession(mode ? { mode } : {})
    try {
      await session.load(resolvedDemoScene({ width, height, duration: seconds }))
      const probe = await runProbe(session)
      console.error(`browser: ${probe.browser.mode}, ${probe.browser.webglRenderer}`)
      const outcome = await renderThroughRung(session, rung as 1 | 2 | 3, {
        out,
        width,
        height,
        fps,
        seconds,
        probe,
      })
      if (!outcome.ok) {
        console.error(`rung ${rung} unavailable: ${outcome.reason}`)
        return 1
      }
      const info = probeMedia(findFfprobe().path, outcome.file)
      const summary = {
        rung,
        file: outcome.file,
        detail: outcome.detail,
        frames: outcome.frames,
        wallMs: Math.round(outcome.ms),
        fpsAchieved: Math.round((outcome.frames / outcome.ms) * 1000),
        realtimeFactor: Number((seconds / (outcome.ms / 1000)).toFixed(2)),
        ffprobe: info.video,
      }
      console.log(JSON.stringify(summary, null, 2))
      return 0
    } finally {
      await session.close()
    }
  }

  console.error(
    'usage: render-host probe [--out dir] | demo --rung 1|2|3 [--seconds n] [--out file]',
  )
  return 2
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : String(e))
    process.exit(1)
  },
)
