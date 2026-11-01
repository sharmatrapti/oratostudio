// WP 2.3: the character catalogue reader (spec 6.2 assets://characters, 9.1 folder layout).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CHARACTER } from '../../../scripts/fixture-character.mjs'
import {
  bestVideo,
  catalogueAsset,
  catalogueSummary,
  characterMeta,
  listCharacters,
  readCharacterFolder,
} from '../src/index.js'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oratostudio-characters-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function folder(name: string, files: string[], info: unknown = CHARACTER.info): string {
  const f = join(dir, name)
  mkdirSync(f, { recursive: true })
  for (const file of files) writeFileSync(join(f, file), '')
  if (info !== null) writeFileSync(join(f, 'info.json'), JSON.stringify(info))
  return f
}

describe('character folders', () => {
  it('prefers high.webm, then mid, then low, and never a mask', () => {
    expect(bestVideo(['low.webm', 'mid.webm', 'high.webm', 'high.mask.webm'])).toBe('high.webm')
    expect(bestVideo(['low.webm', 'mid.mask.webm', 'mid.webm'])).toBe('mid.webm')
    expect(bestVideo(['robot.webm', 'robot.tint.webm'], 'tint')).toBe('robot.webm')
    expect(bestVideo(['info.json'])).toBeNull()
  })

  it('reads a folder into info, video and mask; problems come back as errors', () => {
    const ok = readCharacterFolder(folder('synth', ['high.webm', 'high.mask.webm']), 'synth')
    expect(ok).toMatchObject({ name: 'synth', video: 'high.webm', mask: 'high.mask.webm' })
    expect('info' in ok && ok.info.name).toBe('synth')

    const noMask = readCharacterFolder(folder('nomask', ['high.webm']), 'nomask')
    expect(noMask).toMatchObject({
      errors: ['info.json declares a tint mask but high.mask.webm is not in the folder'],
    })
    const noVideo = readCharacterFolder(folder('novideo', []), 'novideo')
    expect(noVideo).toMatchObject({ errors: ['no .webm video in the folder'] })
    const noInfo = readCharacterFolder(folder('noinfo', ['high.webm'], null), 'noinfo')
    expect(noInfo).toMatchObject({ errors: ['info.json: missing'] })
    const bad = readCharacterFolder(
      folder('bad', ['high.webm'], { ...CHARACTER.info, fps: 0, tint: undefined }),
      'bad',
    )
    expect('errors' in bad && bad.errors[0]).toMatch(/^info\.json: fps: /)
    // A vendor-shaped character (no tint, no facing) needs only info.json and a video.
    const { name, fps, size, actions } = CHARACTER.info
    const plain = { name, fps, size, actions }
    const vendor = readCharacterFolder(folder('robot', ['robot.webm'], plain), 'robot')
    expect(vendor).toMatchObject({ video: 'robot.webm', mask: null })
  })

  it('lists folders by name, usable or not, and an absent catalogue is empty', () => {
    folder('b', ['high.webm', 'high.mask.webm'])
    folder('a', [])
    writeFileSync(join(dir, 'README.md'), 'not a character')
    const list = listCharacters(dir)
    expect(list.map((e) => e.name)).toEqual(['a', 'b'])
    expect('errors' in list[0]!).toBe(true)
    expect('info' in list[1]!).toBe(true)
    expect(listCharacters(join(dir, 'nowhere'))).toEqual([])
  })

  it('the asset meta carries the info.json fields; a probe sets duration and alpha, never size', () => {
    const meta = characterMeta(CHARACTER.info)
    expect(meta).toMatchObject({
      width: 540,
      height: 540,
      duration: 6,
      hasAlpha: true,
      fps: 30,
      facing: 'right',
      groundY: 500,
      tint: { mask: 'mask', default: '#3B6EA8' },
    })
    expect(Object.keys(meta.actions!)).toEqual(['idle', 'wave', 'talk'])
    // A probe of a smaller file never changes the size crops and the ground line are measured in.
    expect(
      characterMeta(CHARACTER.info, { width: 270, height: 270, duration: 6.03 }),
    ).toMatchObject({ width: 540, height: 540, duration: 6.03 })
    const entry = readCharacterFolder(folder('synth', ['high.webm', 'high.mask.webm']), 'synth')
    if (!('info' in entry)) throw new Error(entry.errors.join())
    expect(catalogueAsset(entry)).toMatchObject({
      id: 'synth',
      kind: 'character2d',
      src: 'assets://characters/synth/high.webm',
    })
    expect(catalogueSummary([entry])[0]).toMatchObject({
      name: 'synth',
      tint: { default: '#3B6EA8', mask: 'high.mask.webm' },
      actions: { wave: { seconds: 2, loop: 1 }, idle: { default: true } },
    })
  })

  it('lists the sizes present, each with its mask; a size without its mask is left out', () => {
    const f = folder('sized', [
      'high.webm',
      'high.mask.webm',
      'mid.webm',
      'mid.mask.webm',
      'low.webm', // no low.mask.webm: low cannot be tinted, so it is not a size
    ])
    const entry = readCharacterFolder(f, 'sized')
    if (!('info' in entry)) throw new Error(entry.errors.join())
    expect(entry.sizes).toEqual([
      { file: 'high.webm', width: 540, height: 540 },
      { file: 'mid.webm', width: 270, height: 270 },
    ])
    expect(catalogueAsset(entry).meta.variants).toEqual([
      { src: 'assets://characters/sized/high.webm', width: 540, height: 540 },
      { src: 'assets://characters/sized/mid.webm', width: 270, height: 270 },
    ])
    expect(catalogueSummary([entry])[0]).toMatchObject({
      sizes: ['high.webm 540x540', 'mid.webm 270x270'],
    })
    // A vendor export named otherwise has no sizes and no variants: its one file is played.
    const { name, fps, size, actions } = CHARACTER.info
    const vendor = readCharacterFolder(
      folder('robot', ['robot.webm'], { name, fps, size, actions }),
      'robot',
    )
    if (!('info' in vendor)) throw new Error(vendor.errors.join())
    expect(vendor.sizes).toEqual([])
    expect(catalogueAsset(vendor).meta.variants).toBeUndefined()
  })
})
