// Generated test clips under fixtures/media/gen/ (gitignored). Deterministic on one ffmpeg
// build; tests call ensureGeneratedClips() and regenerate when a file is missing.
//
//   counter.mp4    1920x1080, 30 fps, 10 s, H.264. Frame number n burnt in as text and as
//                  nine 80x80 bit boxes along the top: box k (x = 80 + k * 120, y = 80) is
//                  white when bit k of n is set, so a test reads n back from pixels.
//   alphabox.webm  640x360, 2 s, VP9 with alpha: a red box (120,60)-(520,300) on transparency.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export const COUNTER = {
  width: 1920,
  height: 1080,
  fps: 30,
  seconds: 10,
  boxX0: 80,
  boxStep: 120,
  boxY: 80,
  boxSize: 80,
  bits: 9,
}
export const ALPHABOX = {
  width: 640,
  height: 360,
  seconds: 2,
  box: { x: 120, y: 60, w: 400, h: 240 },
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', windowsHide: true, shell: false })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(`${cmd} exited ${r.status}`)
}

export function makeGeneratedClips(genDir) {
  mkdirSync(genDir, { recursive: true })
  const font = join(root, 'packages', 'assets', 'fonts', 'inter', 'Inter-Variable.ttf')
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
  const c = COUNTER
  const bits = Array.from(
    { length: c.bits },
    (_, k) =>
      `drawbox=x=${c.boxX0 + k * c.boxStep}:y=${c.boxY}:w=${c.boxSize}:h=${c.boxSize}:color=white:t=fill:enable='gt(mod(floor(n/pow(2\\,${k}))\\,2)\\,0)'`,
  )
  run('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `color=c=black:s=${c.width}x${c.height}:r=${c.fps}:d=${c.seconds}`,
    '-vf',
    [
      `drawtext=fontfile='${font}':text='%{n}':fontsize=220:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2`,
      ...bits,
      'format=yuv420p',
    ].join(','),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '18',
    '-g',
    '30',
    join(genDir, 'counter.mp4'),
  ])
  // Alpha through a mask and `alphamerge`: `drawbox` on a transparent source never sets alpha.
  const a = ALPHABOX
  run('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `color=c=red:s=${a.width}x${a.height}:r=30:d=${a.seconds}`,
    '-f',
    'lavfi',
    '-i',
    `color=c=black:s=${a.width}x${a.height}:r=30:d=${a.seconds},` +
      `drawbox=x=${a.box.x}:y=${a.box.y}:w=${a.box.w}:h=${a.box.h}:color=white:t=fill,format=gray`,
    '-filter_complex',
    '[0:v][1:v]alphamerge,format=yuva420p',
    '-c:v',
    'libvpx-vp9',
    '-pix_fmt',
    'yuva420p',
    '-auto-alt-ref',
    '0',
    '-b:v',
    '1M',
    join(genDir, 'alphabox.webm'),
  ])
}

/** Generate the clips unless both files exist. Returns the folder. */
export function ensureGeneratedClips(genDir) {
  const files = ['counter.mp4', 'alphabox.webm'].map((f) => join(genDir, f))
  if (!files.every((f) => existsSync(f))) makeGeneratedClips(genDir)
  return genDir
}

/** Audio fixtures for WP 1.5: two sine tones and a short clip with a sound track. */
export const AUDIO_FIXTURES = {
  tone440: { file: 'tone440.wav', frequency: 440, seconds: 3 },
  tone660: { file: 'tone660.wav', frequency: 660, seconds: 3 },
  /** 2 s of solid colour at 30 fps with an 880 Hz tone. */
  clipWithSound: { file: 'beep.mp4', frequency: 880, seconds: 2 },
}

export function makeAudioFixtures(genDir) {
  mkdirSync(genDir, { recursive: true })
  for (const t of [AUDIO_FIXTURES.tone440, AUDIO_FIXTURES.tone660]) {
    run('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${t.frequency}:sample_rate=48000:duration=${t.seconds}`,
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      join(genDir, t.file),
    ])
  }
  const c = AUDIO_FIXTURES.clipWithSound
  run('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `color=c=0x2E7D32:s=640x360:r=30:d=${c.seconds}`,
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=${c.frequency}:sample_rate=48000:duration=${c.seconds}`,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-g',
    '30',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-shortest',
    join(genDir, c.file),
  ])
}

export function ensureAudioFixtures(genDir) {
  const files = Object.values(AUDIO_FIXTURES).map((f) => join(genDir, f.file))
  if (!files.every((f) => existsSync(f))) makeAudioFixtures(genDir)
  return genDir
}
