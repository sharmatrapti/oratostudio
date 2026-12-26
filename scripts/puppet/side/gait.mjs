// A walk solved from measured gait (WP 2.14), for any body (WP 2.16): planted feet are exact, the rest is fitted so
// the knee follows the real curve. The curves here are the movement library's walk; `gait(v, STRIDE, body)` fits
// them to one character's legs and feet, from her body file.
export const STANCE = 0.6
const rad = (d) => (d * Math.PI) / 180,
  deg = (r) => (r * 180) / Math.PI
export const rot = (x, y, d) => ({
  x: x * Math.cos(rad(d)) - y * Math.sin(rad(d)),
  y: x * Math.sin(rad(d)) + y * Math.cos(rad(d)),
})
const sm = (t) => t * t * (3 - 2 * t)
// knee bend in degrees through one stride (0 = heel lands)
const KEYS = [
  [0, 3],
  [0.07, 9],
  [0.14, 13],
  [0.25, 7],
  [0.36, 3],
  [0.43, 4],
  [0.5, 10],
  [0.6, 38],
  [0.72, 60],
  [0.81, 45],
  [0.9, 15],
  [0.96, 4],
]
const curve = (K, p) => {
  p = ((p % 1) + 1) % 1
  const n = K.length
  let i = n - 1
  for (let k = 0; k < n; k++) if (p >= K[k][0]) i = k
  const at = (j) => [K[((j % n) + n) % n][0] + Math.floor(j / n), K[((j % n) + n) % n][1]],
    a = at(i - 1),
    b = at(i),
    c = at(i + 1),
    d = at(i + 2),
    h = c[0] - b[0],
    t = (p - b[0]) / h
  const sl = (u, v, w) => {
      const l = (v[1] - u[1]) / (v[0] - u[0]),
        r = (w[1] - v[1]) / (w[0] - v[0])
      return l * r <= 0 ? 0 : (2 * l * r) / (l + r)
    },
    m1 = sl(a, b, c),
    m2 = sl(b, c, d)
  return (
    b[1] * (2 * t ** 3 - 3 * t * t + 1) +
    m1 * h * (t ** 3 - 2 * t * t + t) +
    c[1] * (3 * t * t - 2 * t ** 3) +
    m2 * h * (t ** 3 - t * t)
  )
}
export const kneeGoal = (p) => curve(KEYS, p)
// thigh from vertical (+ is forward) and foot tilt (+ is heel up), while the leg swings
const THIGHS = [
    [0, 22],
    [0.15, 17],
    [0.3, 2],
    [0.48, -13],
    [0.6, -5],
    [0.7, 10],
    [0.8, 22],
    [0.87, 26],
    [0.94, 24],
  ],
  FEET = [
    [0, -16],
    [0.14, 0],
    [0.34, 0],
    [0.5, 24],
    [0.6, 58],
    [0.68, 56],
    [0.77, 30],
    [0.86, 3],
    [0.94, -13],
  ]
export const thighGoal = (p) => curve(THIGHS, p),
  footGoal = (p) => curve(FEET, p)
export const NAMES = [
  'reach',
  'h0',
  'a1',
  'b1',
  'a2',
  'b2',
  'land',
  'peelAt',
  'peel',
  'peelS',
  'lift1',
  'lift2',
  'lift3',
  'fwd1',
  'fwd2',
  'turn',
  'toe',
  'toe2',
  'tilt1',
  'tilt2',
  'turn2',
]
export function gait(v, STRIDE, body) {
  const THIGH = body.thigh,
    SHIN = body.shin,
    SOLE = body.foot.sole,
    HEEL = body.foot.heel,
    BALL = body.foot.ball,
    TOE = body.foot.toe - body.foot.ball, // the toes, from the ball they hinge at
    GROUND = body.ground,
    HIP = body.hip[1]
  const g = Object.fromEntries(NAMES.map((n, i) => [n, v[i]]))
  const stance = (q) => {
    const t = Math.max(0, (q - g.peelAt) / (STANCE - g.peelAt)),
      pitch =
        q < 0.14
          ? -g.land * (1 - sm(q / 0.14))
          : g.peel * ((3 - g.peelS) * t * t + (g.peelS - 2) * t ** 3)
    const piv = pitch < 0 ? HEEL : BALL,
      c = rot(piv, SOLE, pitch)
    return { x: g.reach - STRIDE * q + piv - c.x, y: GROUND - c.y, pitch }
  }
  const e = 1e-4,
    A = stance(STANCE),
    A0 = stance(STANCE - e),
    B = stance(0),
    B1 = stance(e),
    D = 1 - STANCE
  const vx0 = ((A.x - A0.x) / e) * D,
    vy0 = ((A.y - A0.y) / e) * D,
    vp0 = ((A.pitch - A0.pitch) / e) * D,
    vx1 = ((B1.x - B.x) / e) * D,
    vy1 = ((B1.y - B.y) / e) * D
  const foot = (p) => {
    p = ((p % 1) + 1) % 1
    if (p <= STANCE) return stance(p)
    const u = (p - STANCE) / D
    const a = 2 * u ** 3 - 3 * u * u + 1,
      b = u ** 3 - 2 * u * u + u,
      c = 1 - a,
      d = u ** 3 - u * u,
      k = 16 * u * u * (1 - u) ** 2
    return {
      x: a * A.x + b * vx0 + c * B.x + d * vx1 + k * (g.fwd1 + g.fwd2 * (u - 0.5)),
      y:
        a * A.y +
        b * vy0 +
        c * B.y +
        d * vy1 -
        k * (g.lift1 + g.lift2 * (u - 0.5) + g.lift3 * (u - 0.5) ** 2),
      pitch: a * A.pitch + b * vp0 + c * B.pitch + k * (g.toe + g.toe2 * (u - 0.5)),
      swing: u,
    }
  }
  const bob = (p) => {
    const w = 4 * Math.PI * p
    return (
      g.h0 +
      g.a1 * Math.cos(w) +
      g.b1 * Math.sin(w) +
      g.a2 * Math.cos(2 * w) +
      g.b2 * Math.sin(2 * w)
    )
  }
  const hipX = (p) => g.turn * Math.cos(2 * Math.PI * p) + g.turn2 * Math.sin(2 * Math.PI * p),
    tilt = (p) => g.tilt1 * Math.cos(2 * Math.PI * p) + g.tilt2 * Math.sin(2 * Math.PI * p)
  const state = (p) => {
    const f = foot(p),
      dx = f.x - hipX(p),
      dy = f.y - HIP - bob(p) - tilt(p),
      d = Math.hypot(dx, dy),
      c = Math.min(d, THIGH + SHIN - 0.1)
    const knee = 180 - deg(Math.acos((THIGH ** 2 + SHIN ** 2 - c * c) / (2 * THIGH * SHIN))),
      al = Math.acos((THIGH ** 2 + c * c - SHIN ** 2) / (2 * THIGH * c)),
      thigh = 90 - deg(Math.atan2(dy, dx) - al)
    const bend = Math.max(0, f.pitch) * (f.swing === undefined ? 1 : Math.max(0, 1 - f.swing * 3)),
      q = rot(BALL, SOLE, f.pitch),
      t = rot(TOE, -8, f.pitch - bend),
      h = rot(HEEL, SOLE, f.pitch)
    return { ...f, d, knee, thigh, low: Math.max(f.y + q.y, f.y + q.y + t.y, f.y + h.y) - GROUND }
  }
  return { foot, bob, hipX, tilt, state, g }
}
