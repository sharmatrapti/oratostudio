// WP 2.6 proof, end to end: the synthetic puppet is rendered by scripts/puppet/render-puppet.ts
// into beauty and mask PNG sequences and packed, unchanged, by scripts/pack-character.ts into
// the folder the renderer plays: the validation pass is silent (every action starts and ends on
// the home pose, the feet stay on the ground line), the three VP9 sizes and their masks exist
// and info.json loads. Needs ffmpeg.
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseCharacterInfo } from '@oratostudio/scene-schema'
import { FRAME_COUNT, makePuppetSource } from '../../scripts/puppet/fixture-puppet.ts'
import { renderPuppet, type RenderReport } from '../../scripts/puppet/render-puppet.ts'
import { packCharacter, type PackReport } from '../../scripts/pack-character.ts'

let tmp: string
let out: string
let rendered: RenderReport
let report: PackReport

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'oratostudio-puppet-e2e-'))
  const src = makePuppetSource(join(tmp, 'src'))
  rendered = renderPuppet(src)
  out = join(tmp, 'packed', 'synth-puppet')
  report = packCharacter(src, { out })
}, 180_000)

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true })
})

describe('puppet to packed character', () => {
  it('renders every frame in both layers', () => {
    expect(rendered.frames).toBe(FRAME_COUNT)
    expect(rendered.files).toBe(FRAME_COUNT * 2)
  })

  it('packs with a silent validation pass', () => {
    expect(report.errors).toEqual([])
    expect(report.warnings).toEqual([])
    expect(report.frames).toBe(FRAME_COUNT)
  })

  it('writes the three sizes with their masks and an info.json that loads', () => {
    for (const f of [
      'high.webm',
      'mid.webm',
      'low.webm',
      'high.mask.webm',
      'mid.mask.webm',
      'low.mask.webm',
    ]) {
      expect(existsSync(join(out, f)), f).toBe(true)
      expect(statSync(join(out, f)).size).toBeGreaterThan(0)
    }
    const parsed = parseCharacterInfo(JSON.parse(readFileSync(join(out, 'info.json'), 'utf8')))
    if (!parsed.ok) throw new Error(parsed.errors.join('; '))
    const info = parsed.info
    expect(Object.keys(info.actions)).toEqual(['idle', 'wave', 'talk'])
    expect(info.size).toEqual({ width: 216, height: 216 })
    // The feet reach row 200 of 216 and the packer measured them.
    expect(info.groundY).toBe(199)
    expect(info.tint).toEqual({ mask: 'mask', default: '#3B6EA8' })
  })
})
