// The synthetic test character (spec 07, 9.1: "the engine is built against a synthetic test
// character"). Generated under fixtures/media/gen/ (gitignored); tests regenerate it when a
// file is missing. Ours, CC0; nothing from any character library (D8).
//
//   char.webm       540x540, 30 fps, 6 s, VP9 with alpha. One long video holding three actions
//                   as time ranges, like a packed character: a body whose colour names the
//                   action (idle green, wave red, talk blue), a white jacket (the tint zone),
//                   a yellow nose on the right (so a mirror shows), feet on a ground line 40 px
//                   above the bottom edge, and the video frame number n burnt in as nine
//                   30x30 bit boxes along the top (box k at x = 60 + 48 k is white when bit k
//                   of n is set) so a test can read back which frame is on screen.
//   char.mask.webm  the tint mask: the jacket rectangle, white with alpha, same timing.
//
// CHARACTER.info is the matching info.json. `wave` carries a crop that leaves out the bit
// boxes, which is how a test sees that crop is applied.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const W = 540
const H = 540
const FPS = 30
const SECONDS = 6

export const CHARACTER = {
  file: 'char.webm',
  maskFile: 'char.mask.webm',
  width: W,
  height: H,
  fps: FPS,
  seconds: SECONDS,
  /** Feet sit on this source row; 40 px of transparency lie below it. */
  groundY: 500,
  body: { x: 170, y: 140, w: 200, h: 360 },
  jacket: { x: 200, y: 220, w: 140, h: 120 },
  nose: { x: 370, y: 200, w: 50, h: 40 },
  bits: { x0: 60, step: 48, y: 20, size: 30, count: 9 },
  colors: {
    idle: [0x2e, 0x9e, 0x4f],
    wave: [0xd9, 0x3a, 0x3a],
    talk: [0x2f, 0x5f, 0xd9],
    nose: [0xf2, 0xc9, 0x4c],
    jacket: [0xff, 0xff, 0xff],
  },
  /** The `info.json` of this character. */
  info: {
    name: 'synth',
    fps: FPS,
    size: { width: W, height: H },
    facing: 'right',
    groundY: 500,
    tint: { mask: 'mask', default: '#3B6EA8' },
    actions: {
      idle: { start: 0, end: 2, loop: { start: 0, end: 2 }, default: true },
      wave: {
        start: 2,
        end: 4,
        loop: { start: 2.5, end: 3.5 },
        crop: { x: 150, y: 120, width: 290, height: 400 },
      },
      talk: { start: 4, end: 6, loop: { start: 4.5, end: 5.5 } },
    },
  },
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', windowsHide: true, shell: false })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(`${cmd} exited ${r.status}`)
}

const hex = (rgb) => '0x' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('')
const box = (b, color, enable) =>
  `drawbox=x=${b.x}:y=${b.y}:w=${b.w}:h=${b.h}:color=${color}:t=fill` +
  (enable ? `:enable='${enable}'` : '')

/** The drawboxes of the character, coloured for the beauty layer or white for its alpha. */
function shapes(colour) {
  const c = CHARACTER
  const fr = (a) => [Math.round(a.start * FPS), Math.round(a.end * FPS) - 1]
  const out = []
  for (const name of ['idle', 'wave', 'talk']) {
    const [f0, f1] = fr(c.info.actions[name])
    out.push(box(c.body, colour ? hex(c.colors[name]) : 'white', `between(n,${f0},${f1})`))
  }
  out.push(box(c.jacket, colour ? hex(c.colors.jacket) : 'white'))
  out.push(box(c.nose, colour ? hex(c.colors.nose) : 'white'))
  for (let k = 0; k < c.bits.count; k++) {
    const b = { x: c.bits.x0 + k * c.bits.step, y: c.bits.y, w: c.bits.size, h: c.bits.size }
    out.push(box(b, 'white', `gt(mod(floor(n/pow(2\\,${k}))\\,2)\\,0)`))
  }
  return out.join(',')
}

const src = (c) => `color=c=${c}:s=${W}x${H}:r=${FPS}:d=${SECONDS}`

function encodeAlpha(colourGraph, alphaGraph, outFile) {
  // Alpha through a mask and `alphamerge`: `drawbox` on a transparent source never sets alpha.
  run('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    colourGraph,
    '-f',
    'lavfi',
    '-i',
    alphaGraph,
    '-filter_complex',
    '[0:v][1:v]alphamerge,format=yuva420p',
    '-c:v',
    'libvpx-vp9',
    '-pix_fmt',
    'yuva420p',
    '-auto-alt-ref',
    '0',
    '-b:v',
    '0',
    '-crf',
    '12',
    '-g',
    '30',
    outFile,
  ])
}

export function makeCharacterFixture(genDir) {
  mkdirSync(genDir, { recursive: true })
  const c = CHARACTER
  encodeAlpha(
    `${src('black')},${shapes(true)}`,
    `${src('black')},${shapes(false)},format=gray`,
    join(genDir, c.file),
  )
  encodeAlpha(
    src('white'),
    `${src('black')},${box(c.jacket, 'white')},format=gray`,
    join(genDir, c.maskFile),
  )
}

/** Generate the character unless both files exist. Returns the folder. */
export function ensureCharacterFixture(genDir) {
  const files = [CHARACTER.file, CHARACTER.maskFile].map((f) => join(genDir, f))
  if (!files.every((f) => existsSync(f))) makeCharacterFixture(genDir)
  return genDir
}

// ---- WP 2.4: the same character as PNG sequences, the input of scripts/pack-character.ts.
//
// makeCharacterSource(dir, opts) writes dir/actions.yaml and dir/render/{beauty,mask}/<action>/
// <frame>.png in Blender's layout. Every action starts and ends on the home pose (green body,
// white jacket, yellow nose, feet on the ground line); in between, wave raises a red arm and
// talk shows a blue mouth. Options plant the faults the packer's validation pass must catch:
//   seam  talk's last frame keeps the mouth open (does not return to the home pose)
//   jump  one frame in wave's loop lifts the whole character by 8% of the height
//   loop  wave's last loop frame drops the arm, so the loop wraps with a jump
// `soft: true` shades the body with gradients, for measuring VP9 banding and size.
import { writeFileSync as writeFile } from 'node:fs'
import { PNG } from 'pngjs'

export const SOURCE = {
  base: 540,
  groundY: 500,
  actions: {
    idle: { frames: [1, 30], loop: [1, 30], default: true },
    wave: { frames: [101, 136], loop: [107, 130] },
    talk: { frames: [201, 242], loop: [210, 233] },
  },
  arm: { x: 370, y: 120, w: 40, h: 120 },
  mouth: { x: 300, y: 180, w: 50, h: 20 },
  colors: { arm: [0xd9, 0x3a, 0x3a], mouth: [0x2f, 0x5f, 0xd9] },
}

function fill(png, box, k, rgba, shade) {
  const x0 = Math.round(box.x * k)
  const y0 = Math.round(box.y * k)
  const x1 = Math.min(png.width, Math.round((box.x + box.w) * k))
  const y1 = Math.min(png.height, Math.round((box.y + box.h) * k))
  for (let y = Math.max(0, y0); y < y1; y++) {
    for (let x = Math.max(0, x0); x < x1; x++) {
      const i = (y * png.width + x) * 4
      const s = shade ? shade((x - x0) / (x1 - x0), (y - y0) / (y1 - y0)) : 1
      png.data[i] = Math.min(255, Math.round(rgba[0] * s))
      png.data[i + 1] = Math.min(255, Math.round(rgba[1] * s))
      png.data[i + 2] = Math.min(255, Math.round(rgba[2] * s))
      png.data[i + 3] = rgba[3] ?? 255
    }
  }
}

/** Soft key light from the top left with a rim on the right: smooth gradients that band. */
const softShade = (u, v) =>
  0.62 + 0.38 * Math.cos(Math.hypot(u - 0.3, v - 0.25) * 1.9) + (u > 0.9 ? 0.15 : 0)

function drawFrame(size, state, layer, soft) {
  const png = new PNG({ width: size, height: size })
  const k = size / SOURCE.base
  const lift = state.lift ?? 0
  const at = (b) => ({ ...b, y: b.y - lift })
  const c = CHARACTER
  if (layer === 'beauty') {
    fill(png, at(c.body), k, [...c.colors.idle, 255], soft ? softShade : null)
    fill(
      png,
      at(c.jacket),
      k,
      [...c.colors.jacket, 255],
      soft ? (u, v) => 0.85 + 0.15 * (1 - v) : null,
    )
    fill(png, at(c.nose), k, [...c.colors.nose, 255])
    if (state.arm)
      fill(png, at(SOURCE.arm), k, [...SOURCE.colors.arm, 255], soft ? softShade : null)
    if (state.mouth) fill(png, at(SOURCE.mouth), k, [...SOURCE.colors.mouth, 255])
  } else {
    // The tint zone: white with alpha, as export_character.py renders it.
    fill(png, at(c.jacket), k, [255, 255, 255, 255])
  }
  return PNG.sync.write(png, { deflateLevel: soft ? 6 : 1 })
}

/** What the character does at a Blender frame of an action. */
function stateAt(name, n, plant) {
  const a = SOURCE.actions[name]
  const inside = n > a.frames[0] + 1 && n < a.frames[1] - 1
  const state = {
    arm: name === 'wave' && inside,
    mouth: name === 'talk' && inside,
    lift: 0,
  }
  if (plant === 'seam' && name === 'talk' && n === a.frames[1]) state.mouth = true
  if (plant === 'jump' && name === 'wave' && n === 118) state.lift = 0.08 * SOURCE.base
  if (plant === 'loop' && name === 'wave' && n === a.loop[1]) state.arm = false
  return state
}

export function sourceActionsYaml(size, name = 'synth') {
  const k = size / SOURCE.base
  const lines = [
    `# Synthetic test character (scripts/fixture-character.mjs), ${size} px.`,
    `name: ${name}`,
    'fps: 30',
    `size: ${size}`,
    'facing: right',
    `groundY: ${Math.round(SOURCE.groundY * k) - 1}`,
    'tint: {mask: mask, default: "#3B6EA8"}',
    'encode: {crf: 24, keyframes: 30}',
    'actions:',
  ]
  for (const [n, a] of Object.entries(SOURCE.actions)) {
    lines.push(
      `  ${n}: {frames: [${a.frames.join(', ')}], loop: [${a.loop.join(', ')}]${a.default ? ', default: true' : ''}}`,
    )
  }
  return lines.join('\n') + '\n'
}

/** Write the PNG source of the synthetic character. Returns the folder. */
export function makeCharacterSource(dir, { size = SOURCE.base, plant = null, soft = false } = {}) {
  mkdirSync(dir, { recursive: true })
  writeFile(join(dir, 'actions.yaml'), sourceActionsYaml(size))
  writeFile(join(dir, 'LICENSE'), 'Synthetic test character, generated. CC0.\n')
  for (const [name, a] of Object.entries(SOURCE.actions)) {
    for (const layer of ['beauty', 'mask']) {
      const out = join(dir, 'render', layer, name)
      mkdirSync(out, { recursive: true })
      for (let n = a.frames[0]; n <= a.frames[1]; n++) {
        const file = join(out, `${String(n).padStart(4, '0')}.png`)
        writeFile(file, drawFrame(size, stateAt(name, n, plant), layer, soft))
      }
    }
  }
  return dir
}
