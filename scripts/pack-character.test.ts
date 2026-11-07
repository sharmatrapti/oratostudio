// WP 2.4, unit half (no ffmpeg, no Blender): actions.yaml is read and checked with field-named
// messages; the plan turns Blender frames into the info.json times; the validation pass finds
// a seam at an action's end, a jump of the feet and a loop that wraps with a jump, and is
// silent on a clean source; the Blender scripts' YAML subset reader agrees with the full
// parser on the template, and their plan modes put the ground line where actions.yaml says.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { makeCharacterSource, SOURCE } from './fixture-character.mjs'
import {
  listFrames,
  onlyActions,
  packCharacter,
  PackError,
  planPack,
  readActionsFile,
  validateFrames,
  type PackPlan,
} from './pack-character.ts'

const blenderDir = join(import.meta.dirname, 'blender')
const template = join(blenderDir, 'actions.yaml')
let tmp: string

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'oratostudio-pack-'))
})
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true })
})

function framesOf(src: string, plan: PackPlan): Map<string, string[]> {
  return new Map(plan.actions.map((a) => [a.name, listFrames(join(src, 'render'), 'beauty', a)]))
}

function source(name: string, plant: 'seam' | 'jump' | 'loop' | null = null) {
  const src = makeCharacterSource(join(tmp, name), { plant })
  const plan = planPack(readActionsFile(join(src, 'actions.yaml')))
  return { src, plan, result: validateFrames(plan, framesOf(src, plan)) }
}

describe('actions.yaml', () => {
  it('the template reads: 13 actions, idle the default, tint and encode settings', () => {
    const f = readActionsFile(template)
    expect(Object.keys(f.actions)).toEqual([
      'idle',
      'talk',
      'listen',
      'point',
      'present',
      'wave',
      'thumbs-up',
      'clap',
      'celebrate',
      'shrug',
      'think',
      'walk',
      'sit',
    ])
    expect(f).toMatchObject({ name: 'nikki', fps: 30, size: 2160, groundY: 'auto' })
    expect(f.encode).toEqual({ crf: 24, keyframes: 30 })
  })

  it('a bad file is refused with every problem named by field', () => {
    const bad = join(tmp, 'bad.yaml')
    writeFileSync(
      bad,
      [
        'name: Nikki',
        'fps: 30',
        'size: 2160',
        'encode: {crf: 99}',
        'actions:',
        '  wave: {frames: [10, 40], loop: [5, 30]}',
        '  talk: {frames: [50, 40]}',
        '  clap: {frames: [60, 70], loops: [61, 69]}',
      ].join('\n'),
    )
    let msg = ''
    try {
      readActionsFile(bad)
    } catch (e) {
      expect(e).toBeInstanceOf(PackError)
      msg = (e as Error).message
    }
    expect(msg).toMatch(/name: lower case letters/)
    expect(msg).toMatch(/encode\.crf: Number must be less than or equal to 63/)
    expect(msg).toMatch(/actions\.wave\.loop: loop 5\.\.30 must lie inside frames 10\.\.40/)
    expect(msg).toMatch(/actions\.talk\.frames: the last frame must not come before the first/)
    expect(msg).toMatch(/actions\.clap: Unrecognized key\(s\) in object: 'loops'/)
  })
})

describe('plan: Blender frames to info.json times', () => {
  it('lays the template end to end; loop ends are exclusive, as the sprite timeline reads them', () => {
    const plan = planPack(readActionsFile(template))
    expect(plan.totalFrames).toBe(1110)
    expect(plan.info.actions.idle).toEqual({
      start: 0,
      end: 4,
      loop: { start: 0, end: 4 },
      default: true,
    })
    // talk follows idle: 120 frames in; intro 9, loop 90, exit 9.
    expect(plan.info.actions.talk).toEqual({ start: 4, end: 7.6, loop: { start: 4.3, end: 7.3 } })
    expect(plan.info.actions.sit!.end).toBe(37)
    expect(plan.info).toMatchObject({ facing: 'right', seatY: 1500 })
    // 'auto': filled in from the home pose by the validation pass, not by the plan.
    expect(plan.info.groundY).toBeUndefined()
  })
})

// Each source is 216 PNGs written by pngjs, a few seconds apiece.
describe('validation pass (spec 9.1)', { timeout: 60_000 }, () => {
  it('a clean source has no errors and no warnings', () => {
    const { result } = source('clean')
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([])
    expect(result.homeGround).toBe(SOURCE.groundY - 1)
    for (const a of result.actions) {
      expect(a.startDiff).toBe(0)
      expect(a.endDiff).toBe(0)
    }
  })

  it('catches a planted seam: an action that does not end on the home pose', () => {
    const { result } = source('seam', 'seam')
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toMatchObject({ action: 'talk', frames: [242] })
    expect(result.errors[0]!.message).toMatch(
      /^talk ends 1\.\d+% of the character away from the home pose \(frame 242; allowed 0\.25%\)/,
    )
  })

  it('warns when the feet jump between frames', () => {
    const { result } = source('jump', 'jump')
    expect(result.errors).toEqual([])
    expect(result.warnings.map((w) => w.frames)).toEqual([
      [117, 118],
      [118, 119],
    ])
    expect(result.warnings[0]!.message).toMatch(/the feet jump 43 px between frames 117 and 118/)
  })

  it('warns when a loop wraps with a jump', () => {
    const { result } = source('loop', 'loop')
    expect(result.errors).toEqual([])
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0]).toMatchObject({ action: 'wave', frames: [130, 107] })
  })

  it("groundY 'auto' is the home pose's feet row; a given groundY the feet miss is an error", () => {
    const src = makeCharacterSource(join(tmp, 'auto'))
    const yaml = join(src, 'actions.yaml')
    writeFileSync(yaml, readFileSync(yaml, 'utf8').replace(/^groundY: .*$/m, 'groundY: auto'))
    const r = packCharacter(src, { check: true })
    expect(r.errors).toEqual([])
    expect(r.info.groundY).toBe(SOURCE.groundY - 1)
    // The camera's line is 8 px off the drawn feet (perspective): stated, it is checked.
    writeFileSync(yaml, readFileSync(yaml, 'utf8').replace(/^groundY: .*$/m, 'groundY: 491'))
    const off = packCharacter(src, { check: true })
    expect(off.errors[0]!.message).toMatch(
      /idle starts with the feet at row 499, 8 px from groundY \(491\)/,
    )
  })

  it('a missing frame is named with the range actions.yaml expects', () => {
    const src = makeCharacterSource(join(tmp, 'missing'))
    unlinkSync(join(src, 'render', 'beauty', 'wave', '0110.png'))
    const plan = planPack(readActionsFile(join(src, 'actions.yaml')))
    expect(() => framesOf(src, plan)).toThrow(
      /beauty\/wave: 1 of 36 frames missing \(110\); actions\.yaml says frames 101\.\.136/,
    )
  })
})

const python = spawnSync('python', ['--version'], { encoding: 'utf8' }).status === 0
function py(script: string, args: string[]): string {
  const r = spawnSync('python', ['-I', '-B', join(blenderDir, script), ...args], {
    encoding: 'utf8',
  })
  if (r.status !== 0) throw new Error(r.stderr || r.stdout)
  return r.stdout
}

describe.runIf(python)('Blender scripts outside Blender', { timeout: 60_000 }, () => {
  it("the YAML subset reader agrees with a full YAML parser on the template and the fixture's file", () => {
    const fixtureYaml = join(makeCharacterSource(join(tmp, 'yaml')), 'actions.yaml')
    for (const file of [template, fixtureYaml]) {
      const r = spawnSync(
        'python',
        [
          '-I',
          '-B',
          '-c',
          'import sys, json; sys.path.insert(0, sys.argv[1]); from actions_file import read_actions; print(json.dumps(read_actions(sys.argv[2], use_pyyaml=False)))',
          blenderDir,
          file,
        ],
        { encoding: 'utf8' },
      )
      expect(r.status, r.stderr).toBe(0)
      expect(JSON.parse(r.stdout)).toEqual(parseYaml(readFileSync(file, 'utf8')))
    }
  })

  it("setup_scene's camera puts the ground line 4% above the bottom", () => {
    const plan = JSON.parse(py('setup_scene.py', ['--plan', '--actions', template]))
    expect(plan).toMatchObject({ lens: 85, size: 2160, groundY: 2074 })
  })

  it('export_character plans a beauty and a mask sequence per action, by Blender frame', () => {
    const plan = JSON.parse(
      py('export_character.py', ['--plan', '--actions', template, '--out', 'w']),
    )
    expect(plan.jobs).toHaveLength(26)
    expect(plan.jobs[2]).toMatchObject({ action: 'talk', layer: 'beauty', start: 201, end: 308 })
    expect(plan.jobs[2].path.replace(/\\/g, '/')).toBe('w/render/beauty/talk/####')
    const only = JSON.parse(
      py('export_character.py', ['--plan', '--actions', template, '--out', 'w', '--only', 'wave']),
    )
    expect(only.jobs.map((j: { layer: string }) => j.layer)).toEqual(['beauty', 'mask'])
  })
})

describe('--only (the art track packs as it grows)', () => {
  it('keeps the named actions in file order, needs the default, and names the nearest action', () => {
    const file = readActionsFile(template)
    const some = onlyActions(file, ['talk', 'idle'])
    expect(Object.keys(some.actions)).toEqual(['idle', 'talk'])
    expect(planPack(some).actions.map((a) => a.name)).toEqual(['idle', 'talk'])
    expect(() => onlyActions(file, ['talk'])).toThrow(/--only must include the default action idle/)
    expect(() => onlyActions(file, ['idle', 'tlak'])).toThrow(
      /--only tlak: no such action.*nearest is "talk"/,
    )
  })
})
