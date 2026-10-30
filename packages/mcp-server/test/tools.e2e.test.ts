// WP 1.6 proof, e2e half: render_video's description examples run through the server on the
// example project (Chrome and ffmpeg), each producing a file with video and audio and no
// leftover .part files.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findFfprobe } from '@oratostudio/render-host'
import { examples, RenderHost } from '../src/index.js'
import { connect, makeFixtureProject, type Harness } from './harness.js'

let h: Harness
let dir: string

beforeAll(async () => {
  dir = makeFixtureProject('oratostudio-e2e-')
  h = await connect(new RenderHost())
  expect((await h.call('project_open', { path: dir })).ok).toBe(true)
})

afterAll(async () => {
  await h?.close()
})

function streamTypes(file: string): string[] {
  const r = spawnSync(
    findFfprobe().path,
    ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file],
    { encoding: 'utf8', windowsHide: true },
  )
  return r.stdout.trim().split(/\r?\n/)
}

describe('render_video examples', () => {
  for (const ex of examples('render_video')) {
    it(`"${ex.says}"`, async () => {
      const r = await h.call(ex.tool, ex.args)
      expect(r.ok, r.text).toBe(true)
      const path = r.json!.path as string
      expect(existsSync(path)).toBe(true)
      expect(streamTypes(path)).toEqual(['video', 'audio'])
      expect(r.json).toMatchObject({ quality: ex.args.quality, audio: { sources: 1 } })
      expect(readdirSync(join(dir, 'renders')).filter((f) => f.includes('.part'))).toEqual([])
    })
  }
})
