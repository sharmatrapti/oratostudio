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
