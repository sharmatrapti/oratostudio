// WP 4.3 proof, the build tools (D18): an action asked to speak is rendered again with the mouth
// moving or still and nothing else changed, planned after every action, and refused by the
// packer when more than the mouth differs.
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { packCharacter, planPack, readActionsFile } from '../pack-character.ts'
import { FRAME_COUNT, makePuppetSource } from './fixture-puppet.ts'
import { renderPuppet } from './render-puppet.ts'

let tmp: string
let src: string
const frame = (layer: string, folder: string, n: number) =>
  join(src, 'render', layer, folder, `${String(n).padStart(4, '0')}.png`)
const same = (layer: string, a: string, b: string, n: number) =>
  readFileSync(frame(layer, a, n)).equals(readFileSync(frame(layer, b, n)))

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'oratostudio-speech-'))
  src = makePuppetSource(join(tmp, 'src'))
  const yaml = join(src, 'actions.yaml')
  writeFileSync(
    yaml,
    readFileSync(yaml, 'utf8')
      .replace(/( {2}wave: .*)\}/, '$1, speech: [moving]}')
      .replace(/( {2}talk: .*)\}/, '$1, speech: [moving, still]}'),
  )
  const keys = join(src, 'actions.puppet.yaml')
  writeFileSync(
    keys,
    `speech: {part: mouth, still: smile, moving: [[open, 3], [smile, 2]]}\n${readFileSync(keys, 'utf8')}`,
  )
  renderPuppet(src)
}, 60_000)
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

describe('speaking versions', () => {
  it('are planned after every action, so no action moves in the video', () => {
    const plan = planPack(readActionsFile(join(src, 'actions.yaml')))
    expect(plan.speech.map((s) => [s.name, s.offset])).toEqual([
      ['wave.moving', FRAME_COUNT],
      ['talk.moving', FRAME_COUNT + 30],
      ['talk.still', FRAME_COUNT + 70],
    ])
    expect(plan.info.actions.wave).toMatchObject({ start: 0.8, speech: { moving: 3.133333 } })
    expect(plan.info.actions.idle!.speech).toBeUndefined()
    expect(plan.totalFrames).toBe(FRAME_COUNT + 110)
  })

  it('differ from the action where the mouth does, and share its mask', () => {
    // wave is drawn with the smile: open for 3 frames, then the smile for 2.
    expect(
      [101, 102, 103, 104, 105, 106].map((n) => same('beauty', 'wave', 'wave.moving', n)),
    ).toEqual([false, false, false, true, true, false])
    // talk is drawn open at 206 and with the smile at 209.
    expect(same('beauty', 'talk', 'talk.still', 206)).toBe(false)
    expect(same('beauty', 'talk', 'talk.still', 209)).toBe(true)
    for (const n of [101, 117, 130]) expect(same('mask', 'wave', 'wave.moving', n)).toBe(true)
  })

  it('pass the packer, which refuses one whose body differs', () => {
    expect(packCharacter(src, { check: true }).errors).toEqual([])
    const target = frame('beauty', 'wave.moving', 117)
    const kept = readFileSync(target)
    copyFileSync(frame('beauty', 'wave', 101), target)
    expect(packCharacter(src, { check: true }).errors.map((e) => e.message)).toEqual([
      'wave.moving differs from wave in more than the mouth at frame 117: switching between them would jump',
    ])
    writeFileSync(target, kept)
  })
})
