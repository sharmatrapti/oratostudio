import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { findFfmpeg, findFfprobe } from './ffmpeg.js'

const require = createRequire(import.meta.url)

describe('ffmpeg discovery', () => {
  it('finds an ffmpeg and an ffprobe', () => {
    expect(findFfmpeg().path.length).toBeGreaterThan(0)
    expect(findFfprobe().path.length).toBeGreaterThan(0)
  })

  it('ffmpeg-static shipped its binary (pnpm onlyBuiltDependencies)', () => {
    const p = require('ffmpeg-static') as string | null
    expect(p, 'ffmpeg-static resolved to no path').toBeTruthy()
    expect(existsSync(p as string), `missing binary at ${p}`).toBe(true)
  })

  it('ffprobe-static shipped its binary', () => {
    const mod = require('ffprobe-static') as { path: string }
    expect(existsSync(mod.path), `missing binary at ${mod.path}`).toBe(true)
  })
})
