// The walk across the frame on the skeleton (WP 2.14, shared in WP 2.16): the character turns from the viewer to
// the side, walks, and turns back. The stride is the movement library's walk (gait.mjs), fitted to her legs in her
// fit.json. The motion is here; a character gives her body file and the drawing of each moment.
//
//   walkAcross({ body, fit, art })  ->  { frame, travel, track, body } for the build tools (scripts/puppet/drawn.ts)
//   art.walk(W)   one side-on moment of the stride, drawn from the trunk, arms, head, hair and legs
//   art.turn(F)   one moment of the turn between the viewer and the side
//   art.HANG      her arms hanging, seen from the front; art.BACK, FRONT, give, rooted: her hair, for the checks
import { gait } from './gait.mjs'

// the jacket's neutral colour: the pack recolours it through the mask
const TINT = '#f4f4f4'
const lerp = (a, b, t) => a + (b - a) * t,
  clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
  sm = (t) => {
    t = clamp(t, 0, 1)
    return t * t * (3 - 2 * t)
  },
  sm5 = (t) => {
    t = clamp(t, 0, 1)
    return t * t * t * (t * (6 * t - 15) + 10)
  },
  rad = (d) => (d * Math.PI) / 180

export function walkAcross({ body: B, fit, art }) {
  const { HANG, BACK, FRONT, give, rooted } = art
  const { foot, bob: BOB, hipX, tilt } = gait(fit.v, fit.STRIDE, B),
    STRIDE = fit.STRIDE
  const THIGH = B.thigh,
    SHIN = B.shin,
    GROUND = B.ground,
    SOLE = B.foot.sole,
    HEEL = B.foot.heel,
    BALL = B.foot.ball,
    X = B.hip[0],
    HIP = B.hip[1],
    FLAT = GROUND - SOLE,
    NEARSPOT = B.front.ankles[0], // where her feet stand when she faces the viewer
    FARSPOT = B.front.ankles[1],
    unit = (THIGH + SHIN) / 800 // lifts and dips are written for a leg of 800 units

  // ---- the frames
  const INTRO = 20,
    LOOP = 30,
    EXIT = 24
  const V = STRIDE / LOOP,
    FLATX = foot(0.2).x + STRIDE * 0.2 // where the planted ankle stands, from the middle at the moment it lands
  const speedUp = (k, T, D) => {
    const t = clamp(k / T, 0, 1)
    return D * (3 * t * t - 2 * t ** 3) + V * T * (t ** 3 - t * t)
  } // from standing to walking speed
  const farBall = (() => {
    const f = foot(0.5),
      a = rad(f.pitch)
    return f.x + BALL * Math.cos(a) - SOLE * Math.sin(a)
  })()
  const D1 = FARSPOT - X + BALL - farBall,
    D2 = FLATX - (NEARSPOT - X)
  const A = (q) => [
    28 * Math.cos(q - 0.15) + 4,
    -(11 - 9 * Math.cos(q - 0.6)),
    -26 * unit * Math.cos(q),
    13 * Math.sin(q - 0.35) + 3,
  ]
  /** How far the hair's ends hang from their place at phase w of the stride: they follow the head a little late. */
  const hang = (w) => ({
    x: 9 * Math.cos(2 * w - 2.3) + 4 * Math.cos(w - 1),
    y: 7 * Math.cos(2 * w - 1.7),
  })
  /** The numbers of one side-on moment of the stride, for art.walk. */
  const stride = (p) => {
    const w = 2 * Math.PI * p,
      bob = BOB(p),
      a = A(w),
      b = A(w + Math.PI)
    return {
      tint: TINT,
      bob,
      lean: -2.4 + 1.4 * Math.cos(2 * w - 0.7),
      arms: [
        [a[0], a[1], a[3], a[2]],
        [b[0], b[1], b[3], b[2]],
      ],
      tw: +(9 * unit * Math.cos(w)).toFixed(1),
      hem: +(6 * unit * Math.cos(2 * w - 1.8)).toFixed(1),
      nod: 1.2 - 1.0 * Math.cos(2 * w - 0.7) + 0.9 * Math.cos(2 * w - 1.9),
      hair: hang(w),
      legs: [0, 0.5].map((q) => ({
        hip: { x: X + hipX(p + q), y: HIP + bob + tilt(p + q) },
        foot: foot(p + q),
      })),
    }
  }
  /** The numbers of one moment of a turn, for art.turn: `go` is how much of the walk is in the body. */
  const moment = ({ uh, ub, uf, near, far, go, p, blink, dip = 0 }) => {
    const w = 2 * Math.PI * p,
      bob = BOB(p) * go + dip
    const mk = (i, a) => [
      lerp(HANG[i][0], a[0], go),
      lerp(HANG[i][1], a[1], go),
      lerp(0, a[3], go),
      a[2] * go,
    ]
    return {
      uh,
      ub,
      uf,
      near,
      far,
      blink,
      bob,
      lean: (-2.4 + 1.4 * Math.cos(2 * w - 0.7)) * go,
      hips: [0, 0.5].map((q) => [hipX(p + q), HIP + bob + tilt(p + q) * go]),
      arms: [mk(0, A(w)), mk(1, A(w + Math.PI))],
      nod: (1.2 - 1.0 * Math.cos(2 * w - 0.7) + 0.9 * Math.cos(2 * w - 1.9)) * go,
      hair: hang(w),
    }
  }
  const flat = (ankle, root) => ({ x: ankle - X - root, y: FLAT, pitch: 0 })
  const blend = (a, b, t) => ({
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    pitch: lerp(a.pitch, b.pitch, t),
    swing: b.swing ?? a.swing,
  })
  /** A planted foot at `spot` on the ground, tipped about its ball (+) or its heel (-). */
  const planted = (ankle, root, pitch) => {
    const v = pitch < 0 ? HEEL : BALL,
      a = rad(pitch)
    return {
      x: ankle - X - root + v - (v * Math.cos(a) - SOLE * Math.sin(a)),
      y: GROUND - (v * Math.sin(a) + SOLE * Math.cos(a)),
      pitch,
    }
  }
  function introAt(k) {
    const root = speedUp(k, INTRO, D1),
      p = (k - INTRO) / LOOP
    const g = foot(p)
    g.x += D1 - V * (INTRO - k) - root
    const t = sm5((k - 5) / (INTRO - 5)),
      lift = sm((k - 5) / 6) * (1 - sm((k - 11) / 9)),
      near = k <= 5 ? flat(NEARSPOT, root) : blend({ ...flat(NEARSPOT, root) }, g, t)
    near.y -= 34 * unit * lift
    if (k > 5) near.pitch += 16 * lift
    const farPitch = p + 0.5 >= 0.14 ? foot(p + 0.5).pitch : 0,
      far = planted(FARSPOT, root, farPitch)
    near.down = k <= 5
    far.down = true
    return {
      root,
      far,
      near,
      uh: sm((k + 1.5) / 11),
      ub: sm((k - 1) / 13),
      uf: [sm((k - 4) / 9), sm((k - 1) / 11)],
      go: sm5((k - 2) / (INTRO - 2)),
      p,
      blink: k >= 3 && k <= 6,
      dip: 10 * unit * Math.sin(Math.PI * clamp(k / 12, 0, 1)) ** 2,
    }
  }
  const STOP = 20
  function exitAt(j) {
    const root =
        j >= STOP
          ? D2
          : (() => {
              const t = j / STOP
              return D2 * (3 * t * t - 2 * t ** 3) + V * STOP * (t ** 3 - 2 * t * t + t)
            })(),
      p = j / LOOP
    const near = planted(X + FLATX, root, Math.min(0, p < 0.14 ? foot(p).pitch : 0))
    const g =
      p + 0.5 <= 0.6 ? planted(X + FLATX - STRIDE / 2, root, foot(p + 0.5).pitch) : foot(p + 0.5)
    if (p + 0.5 > 0.6) g.x += V * j - root
    const t = sm5((j - 3) / 14),
      land = flat(FARSPOT + D2, root),
      far = blend(g, land, t)
    if (j >= 17) Object.assign(far, land)
    far.y = Math.min(far.y, FLAT - 0)
    near.down = true
    far.down = p + 0.5 <= 0.6 || j >= 17
    return {
      root,
      near,
      far,
      uh: 1 - sm((j - 4) / 13),
      ub: 1 - sm((j - 6) / 14),
      uf: [1 - sm((j - 6) / 14), 1 - sm((j - 6) / 11)],
      go: 1 - sm5((j - 1) / 19),
      p,
      blink: j >= 9 && j <= 12,
      dip: 12 * unit * Math.sin(Math.PI * clamp((j - 15) / 12, 0, 1)),
    }
  }
  /** Frame i of the action: the turn away, one stride, the turn back. The first and last are the home pose. */
  function frame(i) {
    if (i === 0 || i === INTRO + LOOP + EXIT - 1) return null
    if (i < INTRO) return art.turn(moment(introAt(i)))
    if (i < INTRO + LOOP) return art.walk(stride((i - INTRO) / LOOP))
    return art.turn(moment(exitAt(i - INTRO - LOOP)))
  }
  /** How far she has come at the start of frame i, in the drawing's pixels. */
  const travel = (i) =>
    i <= INTRO
      ? introAt(i).root
      : i <= INTRO + LOOP
        ? D1 + V * (i - INTRO)
        : D1 + STRIDE + exitAt(Math.min(i - INTRO - LOOP, EXIT)).root
  /** What the build tools check on frame i: the contact point of a foot that is down, its lowest point, its joints. */
  function track(i) {
    i = clamp(i, 0, INTRO + LOOP + EXIT - 1)
    let m
    if (i >= INTRO && i < INTRO + LOOP) {
      const p = (i - INTRO) / LOOP,
        f = (q) => {
          const v = foot(q)
          return { ...v, down: v.swing === undefined }
        }
      m = { near: f(p), far: f(p + 0.5), p, ub: 1, go: 1, dip: 0 }
    } else m = i < INTRO ? introAt(i) : exitAt(i - INTRO - LOOP)
    const { ub, go, p, dip } = m,
      bob = BOB(p) * go + dip,
      read = (f, front, q) => {
        const hx = lerp(front, X + hipX(q), ub),
          hy = HIP + bob + tilt(q) * go,
          d = Math.min(Math.hypot(X + f.x - hx, f.y - hy), THIGH + SHIN - 0.1)
        const a = rad(f.pitch),
          v = f.pitch < 0 ? HEEL : BALL,
          at = (x, y) => [
            f.x + X + x * Math.cos(a) - y * Math.sin(a),
            f.y + x * Math.sin(a) + y * Math.cos(a),
          ]
        return {
          down: f.down,
          contact: f.pitch < 0 ? 'heel' : 'ball',
          x: at(v, SOLE)[0],
          low: Math.max(at(HEEL, SOLE)[1], at(BALL, SOLE)[1]) - GROUND,
          pitch: f.pitch,
          knee:
            180 -
            (Math.acos((THIGH ** 2 + SHIN ** 2 - d * d) / (2 * THIGH * SHIN)) * 180) / Math.PI,
        }
      }
    return { near: read(m.near, B.front.hips[0], p), far: read(m.far, B.front.hips[1], p + 0.5) }
  }
  /** What the lesson checks read on frame i: posture, the turn of the upper body, the arms, the hair. */
  function body(i) {
    i = clamp(i, 0, INTRO + LOOP + EXIT - 1)
    const m =
      i >= INTRO && i < INTRO + LOOP
        ? { p: (i - INTRO) / LOOP, go: 1, uh: 1, dip: 0 }
        : i < INTRO
          ? introAt(i)
          : exitAt(i - INTRO - LOOP)
    const { p, go, uh, dip } = m,
      w = 2 * Math.PI * p,
      lean = (-2.4 + 1.4 * Math.cos(2 * w - 0.7)) * go,
      nod = (1.2 - 1.0 * Math.cos(2 * w - 0.7) + 0.9 * Math.cos(2 * w - 1.9)) * go
    const arm = (a, hang) => ({ swing: lerp(hang[0], a[0], go), elbow: lerp(hang[1], a[1], go) })
    // the joints, for the body model's checks: only once she is fully side-on
    const loop = i >= INTRO && i < INTRO + LOOP,
      feet = loop ? [foot(p), foot(p + 0.5)] : [m.near, m.far],
      sideOn = loop || (m.ub === 1 && m.uf[0] === 1 && m.uf[1] === 1),
      bob = BOB(p) * go + dip
    const pose = !sideOn
      ? undefined
      : {
          at: [0, bob],
          lean,
          neck: nod,
          legs: feet.map((f, k) => ({
            hip: [X + hipX(p + k / 2), HIP + bob + tilt(p + k / 2) * go],
            ankle: [X + f.x, f.y],
            pitch: f.pitch,
            down: loop ? f.swing === undefined : f.down,
          })),
          arms: [A(w), A(w + Math.PI)].map((a, k) => ({
            shift: a[2] * go,
            swing: lerp(HANG[k][0], a[0], go),
            elbow: lerp(HANG[k][1], a[1], go),
            wrist: lerp(0, a[3], go),
          })),
        }
    return {
      pose,
      lean,
      head: lean + nod,
      hip: [travel(i) + hipX(p) * go, HIP + BOB(p) * go + dip],
      shoulders: A(w)[2] * go,
      arms: [arm(A(w), HANG[0]), arm(A(w + Math.PI), HANG[1])],
      hair: [...BACK, ...FRONT].map(([, , , x, y]) => {
        const g = give(x, y),
          h = hang(w),
          [dx, dy] = [g * h.x, g * h.y]
        return { rooted: rooted(x, y), dx: dx * uh, dy: dy * uh }
      }),
    }
  }
  return { frame, travel, track, body, INTRO, LOOP, EXIT, STOP, D1, D2 }
}
