// Fits a walk to one body (WP 2.16): finds the stride's free values so the knee, thigh and foot follow the measured
// curves in gait.mjs. node fit.mjs <stride px> <out fit.json> <seed> <start fit.json> <body.json>
import { gait, kneeGoal, thighGoal, footGoal, NAMES } from './gait.mjs'
import { writeFileSync, readFileSync } from 'node:fs'
const STRIDE = +process.argv[2],
  N = 60,
  OUT = process.argv[3],
  BODY = JSON.parse(readFileSync(process.argv[6], 'utf8')),
  REACH = BODY.thigh + BODY.shin - 0.7
const scale = [20, 10, 10, 10, 4, 4, 4, 0.03, 6, 0.4, 20, 40, 60, 30, 60, 4, 8, 20, 4, 4, 4]
const cost = (v) => {
  const G = gait(v, STRIDE, BODY),
    R = []
  for (let i = 0; i < N; i++) R.push(G.state(i / N))
  let c = 0
  for (let i = 0; i < N; i++) {
    const p = i / N,
      r = R[i],
      e = r.knee - kneeGoal(p),
      w = p < 0.48 || p > 0.93 ? 3 : 1
    c +=
      w * e * e +
      1.2 * (r.thigh - thighGoal(p)) ** 2 +
      (p > 0.36 ? 0.5 : 0) * (r.pitch - footGoal(p)) ** 2
    if (r.d > REACH) c += 60 * (r.d - REACH) ** 2 + 50
    if (r.swing !== undefined) {
      const m = 6 * Math.min(1, Math.min(r.swing, 1 - r.swing) * 8)
      if (r.low > -m) c += 6 * (r.low + m) ** 2
    }
    const a = R[(i + 1) % N],
      b = R[(i + 2) % N]
    for (const [k, m, w] of [
      ['pitch', 2.2, 25],
      ['x', 6, 6],
      ['y', 4, 8],
    ]) {
      const j = Math.abs(b[k] - 2 * a[k] + r[k])
      if (j > m) c += w * (j - m) ** 2
    }
    {
      const j = Math.abs(b.knee - 2 * a.knee + r.knee)
      c += 1.6 * j * j + (j > 1.6 ? 25 * (j - 1.6) ** 2 : 0)
    }
    c +=
      0 +
      0.6 * (b.pitch - 2 * a.pitch + r.pitch) ** 2 +
      0.25 * (b.thigh - 2 * a.thigh + r.thigh) ** 2
  }
  const g = G.g
  if (g.peelAt < 0.24) c += 1e5 * (0.24 - g.peelAt)
  if (g.peelAt > 0.45) c += 1e5 * (g.peelAt - 0.45)
  if (g.land < 12) c += 30 * (12 - g.land) ** 2
  if (g.land > 17) c += 30 * (g.land - 17) ** 2
  if (g.peel > 62) c += 20 * (g.peel - 62) ** 2
  if (g.turn < 8) c += 50 * (8 - g.turn) ** 2
  if (g.turn > 26) c += 50 * (g.turn - 26) ** 2
  for (const [k, m] of [
    ['tilt1', 15],
    ['tilt2', 15],
    ['turn2', 12],
  ])
    if (Math.abs(g[k]) > m) c += 60 * (Math.abs(g[k]) - m) ** 2
  if (g.peelS < 0.6) c += 1e4 * (0.6 - g.peelS)
  if (g.peelS > 2.6) c += 1e4 * (g.peelS - 2.6)
  return c
}
let seed = +process.argv[4] || 1
const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  },
  gs = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(6.283 * rnd())
let best = null,
  bc = 1e18
const start = JSON.parse(readFileSync(process.argv[5], 'utf8')).v
while (start.length < NAMES.length) start.push(0)
for (let s = 0; s < 2; s++) {
  let v = start.map((x, i) => x + gs() * scale[i] * (s ? 0.6 : 0.05)),
    c = cost(v),
    st = 1
  for (let k = 0; k < 45000; k++) {
    const j = Math.floor(rnd() * v.length),
      m = rnd() < 0.4,
      u = v.map((x, i) => ((m ? rnd() < 0.35 : i === j) ? x + gs() * scale[i] * st : x)),
      q = cost(u)
    if (q < c) {
      v = u
      c = q
      st = Math.min(1, st * 1.25)
    } else st = Math.max(0.002, st * 0.993)
    if (k % 6000 === 5999) st = 0.5
  }
  if (c < bc) {
    bc = c
    best = v
  }
}
writeFileSync(OUT, JSON.stringify({ STRIDE, v: best }))
const G = gait(best, STRIDE, BODY),
  R = Array.from({ length: 30 }, (_, i) => G.state(i / 30))
console.log(
  'STRIDE',
  STRIDE,
  'cost',
  bc.toFixed(0),
  NAMES.map((n, i) => n + '=' + best[i].toFixed(2)).join(' '),
)
console.log(
  'goal ',
  R.map((_, i) =>
    kneeGoal(i / 30)
      .toFixed(0)
      .padStart(3),
  ).join(''),
)
console.log('knee ', R.map((r) => r.knee.toFixed(0).padStart(3)).join(''))
console.log('thigh', R.map((r) => r.thigh.toFixed(0).padStart(4)).join(''))
console.log('pitch', R.map((r) => r.pitch.toFixed(0).padStart(4)).join(''))
console.log('low  ', R.map((r) => r.low.toFixed(0).padStart(4)).join(''))
console.log(
  'hip  ',
  R.slice(0, 15)
    .map((_, i) => G.bob(i / 30).toFixed(0))
    .join(' '),
  'maxd',
  Math.max(...R.map((r) => r.d)).toFixed(1),
)
