/* global URL */
// The test body's drawing (WP 2.16): a plain grey figure made of lines and circles, drawn from its body file.
// It gives the shared side-view actions the same three things a real character does: walk(W), pose(P) and
// turn(F). It has no front view, so its turn is the side figure on feet that stand where the front view's would.
import { readFileSync } from 'node:fs'

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
export const BODY = read('./body.json'),
  FIT = read('./fit.json')
const B = BODY,
  X = B.hip[0],
  HIP = B.hip[1]
const n = (v) => +v.toFixed(1),
  lerp = (a, b, t) => a + (b - a) * t,
  clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const NEAR = '#8d939c',
  FAR = '#6f757e',
  TRUNK = '#a3a9b2'
const line = (a, b, w, c) =>
  `<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`

/** A leg from its hip to a foot {x, y, pitch}; `out` is how far the knee shows forward (1 from the side). */
function leg(hip, f, far, out = 1) {
  const an = { x: X + f.x, y: f.y },
    dx = an.x - hip.x,
    dy = an.y - hip.y,
    d = Math.min(Math.hypot(dx, dy), (B.thigh + B.shin) * 0.9995)
  const a = Math.acos(clamp((B.thigh ** 2 + d * d - B.shin ** 2) / (2 * B.thigh * d), -1, 1)),
    q = Math.atan2(dy, dx),
    mid = B.thigh * Math.cos(a),
    side = B.thigh * Math.sin(a) * out
  // the knee is always in front: a knee does not fold forward
  const kn = {
    x: hip.x + mid * Math.cos(q) + side * Math.sin(q),
    y: hip.y + mid * Math.sin(q) - side * Math.cos(q),
  }
  const c = far ? FAR : NEAR,
    { sole, back, toe } = B.foot
  return `${line(hip, kn, 96, c)}${line(kn, an, 78, c)}<g transform="translate(${n(an.x)} ${n(an.y)}) rotate(${n(f.pitch)})"><path d="M ${back} ${sole} L ${back} ${sole - 34} Q ${back + 6} -22 0 -26 L ${toe - 40} ${sole - 44} Q ${toe} ${sole - 30} ${toe} ${sole} Z" fill="${far ? '#565b63' : '#666c75'}"/></g>`
}
/** An arm in the trunk's frame: [swing, elbow, wrist, shift], back is positive as in every side drawing. */
function arm([swing, elbow, wrist, shift], far, fist) {
  const c = far ? FAR : NEAR
  return `<g transform="translate(${n(B.shoulder[0] + shift)} ${B.shoulder[1]}) rotate(${n(swing)})"><line x1="0" y1="0" x2="0" y2="${B.upperArm}" stroke="${c}" stroke-width="84" stroke-linecap="round"/><g transform="translate(0 ${B.upperArm}) rotate(${n(elbow)})"><line x1="0" y1="0" x2="0" y2="${B.forearm}" stroke="${c}" stroke-width="66" stroke-linecap="round"/><g transform="translate(0 ${B.forearm}) rotate(${n(wrist)})"><circle cx="0" cy="${fist ? 30 : 40}" r="${fist ? 42 : 36}" fill="${c}"/></g></g></g>`
}
/** The head on the trunk: a big circle with a nose, so it shows which way it faces and how it nods. */
function head(nod, face) {
  const cx = (B.crown[0] + B.jaw[0]) / 2 + 10,
    cy = (B.crown[1] + B.jaw[1]) / 2,
    r = (B.jaw[1] - B.crown[1]) / 2 + 20
  const mouth =
    face === 'shout'
      ? `<ellipse cx="${cx + r - 34}" cy="${cy + 86}" rx="22" ry="30" fill="#3c4046"/>`
      : `<line x1="${cx + r - 70}" y1="${cy + 90}" x2="${cx + r - 14}" y2="${cy + (face === 'focus' ? 90 : 78)}" stroke="#3c4046" stroke-width="10" stroke-linecap="round"/>`
  return `<g transform="rotate(${n(nod)} ${B.neck[0]} ${B.neck[1]})"><line x1="${B.neck[0]}" y1="${B.neck[1] + 40}" x2="${B.neck[0]}" y2="${B.neck[1] - 30}" stroke="${NEAR}" stroke-width="70" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${TRUNK}"/><path d="M ${cx + r - 6} ${cy - 10} l 46 34 l -46 16 Z" fill="${TRUNK}"/><circle cx="${cx + r - 70}" cy="${cy - 40}" r="16" fill="#3c4046"/>${mouth}</g>`
}
/** The whole figure: trunk at `at`, leaning, with its arms and head; legs from their own hips. */
function figure({
  at,
  lean,
  nod,
  face,
  arms,
  legs,
  fist = false,
  tint = '#f4f4f4',
  bg = '',
  out = 1,
}) {
  const T = (s) =>
    `<g transform="translate(${n(at[0])} ${n(at[1])}) rotate(${n(lean)} ${X} ${HIP})">${s}</g>`
  const trunk = `<g data-tint="1"><line x1="${X}" y1="${HIP - 30}" x2="${B.shoulder[0]}" y2="${B.shoulder[1] + 10}" stroke="${tint}" stroke-width="210" stroke-linecap="round"/></g><line x1="${X - 40}" y1="${HIP}" x2="${X + 40}" y2="${HIP}" stroke="${NEAR}" stroke-width="150" stroke-linecap="round"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2160" height="2160" viewBox="0 0 2160 2160">${bg ? `<rect width="2160" height="2160" fill="${bg}"/>` : ''}${T(arm(arms[1], true, fist))}${leg(legs[1].hip, legs[1].foot, true, out)}${leg(legs[0].hip, legs[0].foot, false, out)}${T(trunk)}${T(head(nod, face))}${T(arm(arms[0], false, fist))}</svg>`
}

/** One side-on moment of a walk (scripts/puppet/side/walk.mjs). */
export const walk = (W) =>
  figure({
    at: [0, W.bob],
    lean: W.lean,
    nod: W.nod,
    arms: W.arms,
    legs: W.legs,
    tint: W.tint,
    bg: W.bg,
  })

/** One side-on moment posed by an action (scripts/puppet/side/karate.mjs). */
export function pose(P) {
  const hip = { x: X + P.hx, y: HIP + P.hy },
    shift = 60 * ((B.thigh + B.shin) / 800) * P.tw
  return figure({
    at: [P.hx, P.hy],
    lean: P.lean,
    nod: P.head,
    face: P.face,
    fist: P.fist > 0.5,
    arms: [
      [P.n[0], P.n[1], P.n[2], shift],
      [P.f[0], P.f[1], P.f[2], -shift],
    ],
    legs: [
      { hip, foot: P.nf },
      { hip, foot: P.ff },
    ],
    tint: P.tint,
    bg: P.bg,
  })
}

/** One moment of the turn: the side figure, its hips and knees coming round as the body turns. */
export function turn({ ub, near, far, bob, lean, hips, arms, nod }) {
  return figure({
    at: [0, bob],
    lean,
    nod,
    arms,
    legs: [near, far].map((foot, k) => ({
      hip: { x: lerp(B.front.hips[k], X + hips[k][0], ub), y: hips[k][1] },
      foot,
    })),
    out: ub,
  })
}

// its arms hang straight; it has no hair for the checks to follow
export const HANG = [
    [0, 0, 0],
    [0, 0, 0],
  ],
  BACK = [],
  FRONT = [],
  give = () => 0,
  rooted = () => true
