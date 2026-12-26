// Karate on the skeleton (WP 2.15, shared in WP 2.16), seen from the side and in place: the character turns from the
// viewer, bows, steps back into a front stance, then punch, punch, front kick (the loop), stands up, bows and turns
// back. The motion is here; a character gives her body file and the drawing of each moment. Distances are written
// for a leg of 800 units and scaled to the character's leg; angles are the same for every body.
//
//   karate({ body, art })  ->  { frame, travel, track, body } for the build tools (scripts/puppet/drawn.ts)
//   art.pose(P)   one side-on moment drawn from hips, lean, shoulder turn, head, arms, feet, face, hair
//   art.turn(F)   one moment of the turn between the viewer and the side
//   art.HANG      her arms hanging, seen from the front; art.BACK, FRONT, give, rooted: her hair, for the checks
import { rangesOf } from '../body/human.ts'

export function karate({ body: B, art }) {
  const { pose, turn: figureAt, HANG, BACK, FRONT, give, rooted } = art
  const THIGH = B.thigh,
    SHIN = B.shin,
    GROUND = B.ground,
    HIP = B.hip[1],
    SOLE = B.foot.sole,
    HEEL = B.foot.heel,
    BALL = B.foot.ball,
    unit = (THIGH + SHIN) / 800 // distances are written for a leg of 800 units

  // the jacket's neutral colour, as in the turn: the pack recolours it through the mask
  const TINT = '#f4f4f4'
  const X = B.hip[0],
    FLAT = GROUND - SOLE
  const rad = (d) => (d * Math.PI) / 180,
    deg = (r) => (r * 180) / Math.PI
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
    lerp = (a, b, t) => a + (b - a) * t,
    sm = (t) => {
      const u = clamp(t, 0, 1)
      return u * u * (3 - 2 * u)
    }
  const E = {
    io: (t) => t * t * (3 - 2 * t),
    out: (t) => 1 - (1 - t) ** 3,
    in: (t) => t * t,
    back: (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2, // fast, a little past, then settled: a strike
    lin: (t) => t,
  }

  // ---- where her feet are. Turning on the spot leaves them where the front view has them: the far (left) foot
  // ahead, the near one behind. The far foot never moves in the whole action.
  const FAR = B.front.ankles[1],
    NEAR = B.front.ankles[0],
    BACKFOOT = FAR - 730 * unit // the near foot in the stance

  // ---- body poses: hip offset, lean (+ forward), shoulder turn (+ near shoulder forward), head, arms [swing, elbow, wrist]
  const S = { hx: 0, hy: 6, lean: 0, tw: 0, head: 0, n: [4, -10, 0], f: [-2, -10, 0], fist: 0 }
  const BOW = {
    hx: -40,
    hy: 14,
    lean: 30,
    tw: 0,
    head: 10,
    n: [-16, -6, 0],
    f: [-20, -6, 0],
    fist: 0,
  }
  const G = {
    hx: -222,
    hy: 135,
    lean: 4,
    tw: -0.5,
    head: -3,
    n: [22, -120, 0],
    f: [-48, -78, 0],
    fist: 1,
  }
  const P1 = {
    hx: -210,
    hy: 135,
    lean: 5,
    tw: 1,
    head: -4,
    n: [-97, -2, 0],
    f: [30, -122, 0],
    fist: 1,
  }
  const P2 = {
    hx: -216,
    hy: 135,
    lean: 5,
    tw: -1,
    head: -5,
    n: [32, -124, 0],
    f: [-95, -2, 0],
    fist: 1,
  }
  const K0 = { ...G, hx: -184, hy: 128, lean: 5 }
  // through the kick she stands tall on a straight leg (the owner, 2026-12-26)
  const KC = {
    hx: 48,
    hy: 10,
    lean: -3,
    tw: 0.2,
    head: 2,
    n: [20, -105, 0],
    f: [-40, -90, 0],
    fist: 1,
  }
  const KX = {
    hx: 58,
    hy: 6,
    lean: -9,
    tw: 0.35,
    head: 7,
    n: [30, -95, 0],
    f: [-35, -95, 0],
    fist: 1,
  }
  const KC2 = { ...KC, hx: 28, hy: 12 }
  const GD = { ...G, hy: 147, lean: 5 }

  // ---- the frames: the turn, the bow, into the stance | the loop | out of the stance, the bow, the turn back
  const TURN = 20,
    L = 70,
    LOOP = 72,
    EX = L + LOOP,
    OUT = EX + 50,
    N = OUT + 24
  const keys = [
    [0, S],
    [22, S],
    [32, BOW, 'io'],
    [40, BOW],
    [50, S, 'io'],
    [61, G, 'io'],
    [L, G],
    // the loop. A strike: 4 frames out with the body leading, then held.
    [L + 4, P1, 'back', 1],
    [L + 11, P1],
    [L + 15, P2, 'back', 1],
    [L + 23, P2],
    [L + 29, G, 'io'],
    [L + 30, G],
    [L + 33, K0, 'in'],
    [L + 42, KC, 'io'],
    [L + 46, KX, 'io'],
    [L + 48, KX],
    [L + 52, KC2, 'io'],
    [L + 61, GD, 'io'],
    [L + 67, G, 'io'],
    [EX, G],
    [EX + 14, S, 'io'],
    [EX + 18, S],
    [EX + 28, BOW, 'io'],
    [EX + 36, BOW],
    [EX + 46, S, 'io'],
    [N, S],
  ]
  function bodyAt(fr) {
    let i = 0
    while (i < keys.length - 2 && keys[i + 1][0] <= fr) i++
    const [f0, a] = keys[i],
      [f1, b, ease = 'lin', lead = 0] = keys[i + 1]
    const t = clamp((fr - f0) / (f1 - f0), 0, 1),
      e = E[ease]
    // in a strike the hips and shoulders arrive first and the arm last
    const tb = lead ? e(Math.min(1, t * 1.5)) : e(t),
      ta = lead ? e(clamp((t - 0.2) / 0.8, 0, 1)) : e(t)
    const m = (k, u) => lerp(a[k], b[k], u),
      v = (k, u) => a[k].map((x, j) => lerp(x, b[k][j], u))
    return {
      hx: m('hx', tb) * unit,
      hy: m('hy', tb) * unit,
      lean: m('lean', tb),
      tw: m('tw', tb),
      head: m('head', tb),
      n: v('n', ta),
      f: v('f', ta),
      fist: m('fist', E.io(t)),
    }
  }

  // ---- the near leg: planted, stepping, or in the air by its thigh and knee angles
  const hipAt = (fr) => {
    const b = bodyAt(fr)
    return { x: X + b.hx, y: HIP + b.hy }
  }
  /** A foot standing at `ankle` on the ground, tipped about its ball (+) or its heel (-). */
  const planted = (ankle, pitch) => {
    const v = pitch < 0 ? HEEL : BALL,
      a = rad(pitch)
    return {
      x: ankle - X + v - (v * Math.cos(a) - SOLE * Math.sin(a)),
      y: GROUND - (v * Math.sin(a) + SOLE * Math.cos(a)),
      pitch,
      down: true,
    }
  }
  /** The thigh and knee angles that put the ankle where the foot says. */
  function angles(hip, f) {
    const dx = X + f.x - hip.x,
      dy = f.y - hip.y,
      d = Math.min(Math.hypot(dx, dy), (THIGH + SHIN) * 0.9995)
    const a = Math.acos(clamp((THIGH ** 2 + d * d - SHIN ** 2) / (2 * THIGH * d), -1, 1)),
      th = Math.atan2(dy, dx) - a
    const kx = hip.x + THIGH * Math.cos(th),
      ky = hip.y + THIGH * Math.sin(th)
    const sh = Math.atan2(f.y - ky, X + f.x - kx)
    return { th: deg(th), kb: deg(sh - th), flex: f.pitch - (deg(sh) - 90) }
  }
  function air(hip, { th, kb, flex }) {
    const t = rad(th),
      s = rad(th + kb)
    return {
      x: hip.x + THIGH * Math.cos(t) + SHIN * Math.cos(s) - X,
      y: hip.y + THIGH * Math.sin(t) + SHIN * Math.sin(s),
      pitch: th + kb - 90 + flex,
      swing: 1,
      down: false,
    }
  }
  /** How far the heel is up when a foot stands on its ball at `ankle` with its ankle joint at `flex` degrees. */
  function onBall(fr, ankle, flex) {
    let pitch = 0
    for (let k = 0; k < 12; k++)
      pitch = flex - angles(hipAt(fr), planted(ankle, Math.max(0, pitch))).flex + pitch
    return Math.max(0, pitch)
  }
  /**
   * A step from one spot to another. The foot is carried the way a foot hangs: its ankle keeps the bend it left
   * the ground with, relaxes toes-down in the air, and arrives with the bend it lands with (WP 2.16: the body
   * model found it held level under a tipped shin). `p0` and `p1` are the heel's lift at take-off and landing.
   */
  function step(fr, f0, f1, from, to, lift, p0 = 0, p1 = 0) {
    const t = clamp((fr - f0) / (f1 - f0), 0, 1),
      u = E.io(t)
    const a = planted(from, p0),
      b = planted(to, p1)
    if (t <= 0) return a
    if (t >= 1) return b
    const f = {
      x: lerp(a.x, b.x, u),
      y: lerp(a.y, b.y, u) - lift * Math.sin(Math.PI * t),
      pitch: 0,
    }
    const tip = -angles(hipAt(fr), f).flex, // the shin's lean, which a level foot would have to make up
      flex =
        lerp(angles(hipAt(f0), a).flex, angles(hipAt(f1), b).flex, u) + 12 * Math.sin(Math.PI * t)
    const pitch = tip + flex,
      r = rad(pitch),
      low = Math.max(HEEL * Math.sin(r), BALL * Math.sin(r)) + SOLE * Math.cos(r) + f.y - GROUND
    // the sole clears the floor all the way: a tipped foot is carried that much higher
    return {
      ...f,
      y: f.y - Math.max(0, low + 3 * Math.sin(Math.PI * t)),
      pitch,
      swing: 1,
      down: false,
    }
  }
  // the back foot of the stance: it lands on its ball and the heel comes down; it leaves heel first
  const REST = -12 // the ankle's bend as the foot meets or leaves the floor, inside what an ankle gives
  const IN = [51, 63, 68],
    AWAY = [EX + 1, EX + 4, EX + 12]
  let TIPS = null
  const tips = () =>
    (TIPS ??= [
      onBall(IN[1], BACKFOOT, REST),
      onBall(AWAY[1], BACKFOOT, REST),
      onBall(L + 61, BACKFOOT, REST), // back from the kick
      onBall(L + 33, BACKFOOT, REST), // leaving for the kick
      // stepping up out of the stance it lands flat if this body's ankle gives that much (within the check's
      // half degree), else on its ball
      angles(hipAt(AWAY[2]), planted(NEAR, 0)).flex < -(rangesOf(B).ankle.extend + 0.4)
        ? onBall(AWAY[2], NEAR, -rangesOf(B).ankle.extend)
        : 0,
    ])
  function nearFoot(fr) {
    if (fr <= 50) return planted(NEAR, 0)
    if (fr < IN[1]) return step(fr, IN[0], IN[1], NEAR, BACKFOOT, 46 * unit, 0, tips()[0])
    if (fr < IN[2]) return planted(BACKFOOT, tips()[0] * (1 - E.io((fr - IN[1]) / (IN[2] - IN[1]))))
    if (fr >= AWAY[2]) return planted(NEAR, tips()[4] * (1 - E.io(clamp((fr - AWAY[2]) / 4, 0, 1))))
    if (fr >= AWAY[1])
      return step(fr, AWAY[1], AWAY[2], BACKFOOT, NEAR, 46 * unit, tips()[1], tips()[4])
    if (fr > AWAY[0])
      return planted(BACKFOOT, tips()[1] * E.io((fr - AWAY[0]) / (AWAY[1] - AWAY[0])))
    if (fr < L || fr >= EX) return planted(BACKFOOT, 0)
    const o = fr - L
    if (o <= 30 || o >= 66) return planted(BACKFOOT, 0)
    if (o >= 61) return planted(BACKFOOT, tips()[2] * (1 - E.io((o - 61) / 5))) // the heel comes down
    if (o <= 33) return planted(BACKFOOT, tips()[3] * E.io((o - 30) / 3)) // the heel lifts, on the ball
    const A0 = angles(hipAt(L + 33), planted(BACKFOOT, tips()[3])),
      A1 = angles(hipAt(L + 61), planted(BACKFOOT, tips()[2]))
    // The kick's four steps. Inside a group the leg passes through the middle key without stopping.
    const chamber = { th: -14, kb: 114, flex: 12 },
      out = { th: -9, kb: 3, flex: 26 },
      held = { th: -10, kb: 2, flex: 26 },
      back = { th: -8, kb: 110, flex: 12 }
    const groups = [
      [
        [33, A0],
        [37, { th: 62, kb: 84, flex: 14 }],
        [42, chamber],
      ],
      [
        [42, chamber],
        [46, out],
      ],
      [
        [46, out],
        [48, held],
      ],
      [
        [48, held],
        [52, back],
      ],
      [
        [52, back],
        [57, { th: 80, kb: 76, flex: 8 }],
        [61, A1],
      ],
    ]
    const g = groups.find((q) => o <= q[q.length - 1][0]) ?? groups[groups.length - 1]
    const through = (k) => {
      let i = 0
      while (i < g.length - 2 && g[i + 1][0] <= o) i++
      const t0 = g[i][0],
        t1 = g[i + 1][0],
        v0 = g[i][1][k],
        v1 = g[i + 1][1][k],
        h = t1 - t0,
        t = clamp((o - t0) / h, 0, 1)
      const slope = (j) =>
        j <= 0 || j >= g.length - 1
          ? 0
          : (g[j + 1][1][k] - g[j - 1][1][k]) / (g[j + 1][0] - g[j - 1][0])
      return (
        v0 * (2 * t ** 3 - 3 * t * t + 1) +
        slope(i) * h * (t ** 3 - 2 * t * t + t) +
        v1 * (3 * t * t - 2 * t ** 3) +
        slope(i + 1) * h * (t ** 3 - t * t)
      )
    }
    const f = air(hipAt(fr), { th: through('th'), kb: through('kb'), flex: through('flex') })
    const an = rad(f.pitch),
      y = (x) => f.y + x * Math.sin(an) + SOLE * Math.cos(an) - GROUND,
      under = Math.max(y(HEEL), y(BALL))
    if (under > -2) f.y -= under + 2 // never through the floor
    return f
  }

  // ---- follow-through: the ends of her hair and the jacket hem trail the head and the hips on a damped spring
  const headAt = (b) => {
    const a = rad(b.lean)
    return { x: b.hx + 500 * unit * Math.sin(a), y: b.hy - 500 * unit * Math.cos(a) }
  }
  const face = (fr) => {
    const o = fr - L
    if (fr < 56 || fr > EX + 8) return 'smile' // the bows
    return fr < EX && o >= 44 && o <= 50 ? 'shout' : 'focus' // the shout is on the kick
  }
  let ALL = null
  function all() {
    const out = [],
      sp = { x: 0, y: 0, vx: 0, vy: 0 },
      hm = { x: 0, v: 0 }
    const W = 2 * Math.PI * 2.1,
      Z = 0.42,
      dt = 1 / 30 / 6
    for (let fr = 0; fr < N; fr++) {
      const b = bodyAt(fr),
        h0 = headAt(bodyAt(fr - 1)),
        h1 = headAt(b),
        h2 = headAt(bodyAt(fr + 1))
      const ax = (h2.x - 2 * h1.x + h0.x) * 900,
        ay = (h2.y - 2 * h1.y + h0.y) * 900
      const hax = (bodyAt(fr + 1).hx - 2 * b.hx + bodyAt(fr - 1).hx) * 900
      for (let k = 0; k < 6; k++) {
        sp.vx += (-W * W * sp.x - 2 * Z * W * sp.vx - ax) * dt
        sp.x += sp.vx * dt
        sp.vy += (-W * W * sp.y - 2 * Z * W * sp.vy - ay) * dt
        sp.y += sp.vy * dt
        hm.v += (-W * W * hm.x - 2 * Z * W * hm.v - hax) * dt
        hm.x += hm.v * dt
      }
      out.push({
        ...b,
        face: face(fr),
        nf: nearFoot(fr),
        ff: planted(FAR, 0),
        hair: { x: clamp(sp.x, -30, 30), y: clamp(sp.y, -22, 22) },
        hem: clamp(hm.x * 0.5, -9, 9),
      })
    }
    return out
  }
  const P = (i) => (ALL ??= all())[clamp(i, 0, N - 1)]

  // ---- the turns: from the viewer to the side on the spot, and back. The feet stay where they are.
  /** How far she is turned on frame i: null in the side view, else what the turn drawing needs. */
  function turned(i) {
    const turn = (uh, ub, uf, blink, dip) => ({
      uh,
      ub,
      uf,
      blink,
      dip: (6 * ub + dip) * unit,
      arms: [0, 1].map((k) => [
        lerp(HANG[k][0], (k ? S.f : S.n)[0], ub),
        lerp(HANG[k][1], -10, ub),
        0,
        0,
      ]),
    })
    if (i < TURN) {
      return turn(
        sm((i + 1.5) / 11),
        sm((i - 1) / 13),
        [sm((i - 4) / 9), sm((i - 1) / 11)],
        i >= 3 && i <= 6,
        8 * Math.sin(Math.PI * clamp(i / 12, 0, 1)) ** 2,
      )
    }
    if (i < OUT) return null
    const j = i - OUT
    return turn(
      1 - sm((j - 4) / 13),
      1 - sm((j - 6) / 14),
      [1 - sm((j - 6) / 14), 1 - sm((j - 6) / 11)],
      j >= 9 && j <= 12,
      8 * Math.sin(Math.PI * clamp((j - 8) / 12, 0, 1)) ** 2,
    )
  }
  const stand = (ankle) => ({ x: ankle - X, y: FLAT, pitch: 0, down: true })

  // ---- what the build tools read (scripts/puppet/drawn.ts)
  /** Frame i as an SVG; the first and the last are the home pose. */
  function frame(i) {
    if (i <= 0 || i >= N - 1) return null
    const t = turned(i)
    if (!t) return pose({ ...P(i), tint: TINT })
    return figureAt({
      uh: t.uh,
      ub: t.ub,
      uf: t.uf,
      near: stand(NEAR),
      far: stand(FAR),
      blink: t.blink,
      bob: t.dip,
      lean: 0,
      hips: [
        [0, HIP + t.dip],
        [0, HIP + t.dip],
      ],
      arms: t.arms,
      nod: 0,
      hair: { x: 0, y: 0 },
    })
  }
  /** She stays where she is. */
  const travel = () => 0
  function track(i) {
    i = clamp(i, 0, N - 1)
    const t = turned(i),
      p = P(i)
    const read = (f, hip) => {
      const a = rad(f.pitch),
        v = f.pitch < 0 ? HEEL : BALL,
        at = (x) => [
          X + f.x + x * Math.cos(a) - SOLE * Math.sin(a),
          f.y + x * Math.sin(a) + SOLE * Math.cos(a),
        ]
      const d = Math.min(Math.hypot(X + f.x - hip.x, f.y - hip.y), THIGH + SHIN - 0.1)
      return {
        down: f.down,
        contact: f.pitch < 0 ? 'heel' : 'ball',
        x: at(v)[0],
        low: Math.max(at(HEEL)[1], at(BALL)[1]) - GROUND,
        pitch: f.pitch,
        knee: 180 - deg(Math.acos((THIGH ** 2 + SHIN ** 2 - d * d) / (2 * THIGH * SHIN))),
      }
    }
    if (t) {
      const y = HIP + t.dip
      return {
        near: read(stand(NEAR), { x: lerp(B.front.hips[0], X, t.ub), y }),
        far: read(stand(FAR), { x: lerp(B.front.hips[1], X, t.ub), y }),
      }
    }
    const hip = { x: X + p.hx, y: HIP + p.hy }
    return { near: read(p.nf, hip), far: read(p.ff, hip) }
  }
  /**
   * What a frame does on purpose that a check would report. The two bows: she bends 30 degrees and her head
   * follows. The kick, from the raised knee to the knee coming back: she leans back as the leg goes out, and the
   * shin snaps.
   *
   * And what the body model found on 2026-12-26, which the owner chose to keep:
   * - the back foot of the stance stands flat under a shin tipped well forward, and the back hip is a little past
   *   an average one. A karate stance turns the back foot out, which a side view cannot show.
   * - she drives her weight past her front foot going into the kick; the kicking leg and the lean back answer it.
   */
  function meant(i) {
    const out = []
    if ((i >= 22 && i <= 50) || (i >= EX + 18 && i <= EX + 46)) out.push('lean', 'head')
    const o = i - L,
      loop = i >= L && i < EX
    if (loop && o >= 40 && o <= 54) out.push('lean', 'snap')
    if (i >= IN[1] && i <= AWAY[1] && P(i).nf.down) out.push('ankle-near', 'hip-near')
    if (loop && o >= 34 && o <= 41) out.push('balance')
    return out
  }
  function body(i) {
    i = clamp(i, 0, N - 1)
    const t = turned(i),
      p = P(i)
    const hair = [...BACK, ...FRONT].map(([, , , x, y]) => ({
      rooted: rooted(x, y),
      dx: t ? 0 : give(x, y) * p.hair.x,
      dy: t ? 0 : give(x, y) * p.hair.y,
    }))
    if (t) {
      return {
        lean: 0,
        head: 0,
        hip: [X, HIP + t.dip],
        shoulders: 0,
        arms: t.arms.map(([swing, elbow]) => ({ swing, elbow })),
        hair,
      }
    }
    const hip = [X + p.hx, HIP + p.hy]
    return {
      // the joints, for the body model's checks
      pose: {
        at: [p.hx, p.hy],
        lean: p.lean,
        neck: p.head,
        legs: [p.nf, p.ff].map((f) => ({
          hip,
          ankle: [X + f.x, f.y],
          pitch: f.pitch,
          down: f.down,
        })),
        arms: [p.n, p.f].map((a, side) => ({
          shift: (side ? -60 : 60) * unit * p.tw,
          swing: a[0],
          elbow: a[1],
          wrist: a[2],
        })),
      },
      lean: p.lean,
      head: p.lean + p.head,
      hip: [X + p.hx, HIP + p.hy],
      shoulders: 60 * p.tw,
      arms: [
        { swing: p.n[0], elbow: p.n[1] },
        { swing: p.f[0], elbow: p.f[1] },
      ],
      hair,
      meant: meant(i),
    }
  }
  return { frame, travel, track, body, TURN, L, LOOP, EX, OUT, N }
}
