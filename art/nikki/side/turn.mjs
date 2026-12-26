// Nikki's walk across: she turns from the front to the side, walks, and turns back to the front (WP 2.14).
// u is how far she has turned: 0 is the front drawing (puppet.svg), 1 the side drawing (side.mjs).
// Facing screen right, the limb at screen left in front is the near one from the side.
import { SKIN, taper, draw, foot, BOB, hipX, tilt, STRIDE } from './side.mjs'
import { THIGH, SHIN, GROUND } from './gait.mjs'
const HAIR = '#4a2c1a',
  PANTS = '#8a8178',
  CREAM = '#f3e8d2',
  TINT = '#f4f4f4',
  X = 1080,
  HIP = 1190,
  FLAT = 1990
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
const n1 = (v) => +v.toFixed(1)

// ---- shapes: an outline as points, and the shape between two outlines
function points(d) {
  const t = d.match(/[MLQCZ]|-?[\d.]+/g)
  let i = 0,
    c = '',
    x = 0,
    y = 0,
    out = []
  const num = () => +t[i++]
  while (i < t.length) {
    if (/[A-Z]/.test(t[i])) c = t[i++]
    if (c === 'Z') continue
    if (c === 'M' || c === 'L') {
      const a = num(),
        b = num()
      if (c === 'L') for (let k = 1; k < 8; k++) out.push([lerp(x, a, k / 8), lerp(y, b, k / 8)])
      x = a
      y = b
      out.push([x, y])
      if (c === 'M') c = 'L'
      continue
    }
    const p = [[x, y]]
    for (let k = 0; k < (c === 'Q' ? 2 : 3); k++) p.push([num(), num()])
    for (let k = 1; k <= 12; k++) {
      let q = p.map((v) => [...v])
      while (q.length > 1)
        q = q.slice(1).map((v, j) => [lerp(q[j][0], v[0], k / 12), lerp(q[j][1], v[1], k / 12)])
      out.push(q[0])
    }
    ;[x, y] = p.at(-1)
  }
  return out
}
const N = 120
function ring(pts, fx) {
  // clockwise from the top, where the outline crosses x=fx, N points evenly along it
  let area = 0
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]
    area += p[0] * q[1] - q[0] * p[1]
  })
  if (area < 0) pts = [...pts].reverse()
  let best = 0,
    by = 1e9
  pts.forEach((p, i) => {
    const q = Math.abs(p[0] - fx) * 0.6 + p[1]
    if (q < by) {
      by = q
      best = i
    }
  })
  return even([...pts.slice(best), ...pts.slice(0, best), pts[best]], N)
}
function even(pts, n, open = false) {
  const len = [0]
  for (let i = 1; i < pts.length; i++)
    len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const L = len.at(-1),
    out = []
  let j = 1
  for (let k = 0; k < n; k++) {
    const at = (L * k) / (open ? n - 1 : n)
    while (j < len.length - 1 && len[j] < at) j++
    const t = (at - len[j - 1]) / (len[j] - len[j - 1] || 1)
    out.push([lerp(pts[j - 1][0], pts[j][0], t), lerp(pts[j - 1][1], pts[j][1], t)])
  }
  return out
}
const path = (r, close = true) =>
  'M ' + r.map((p) => `${n1(p[0])} ${n1(p[1])}`).join(' L ') + (close ? ' Z' : '')
const mix = (a, b, t) => a.map((p, i) => [lerp(p[0], b[i][0], t), lerp(p[1], b[i][1], t)])
const wide = (pts, k) => pts.map(([x, y]) => [X + (x - X) * k, y])
const shape = (a, b, fa = X, fb = X, kb = 1) => {
  const A = ring(points(a), fa),
    B = ring(wide(points(b), kb), fb)
  return (t) => path(mix(A, B, t))
}
const line = (a, b, kb = 1) => {
  const A = even(points(a), 24, true),
    B = even(wide(points(b), kb), 24, true)
  return (t) => path(mix(A, B, t), false)
}
const fade = (o, s) => (o <= 0.01 ? '' : `<g opacity="${n1(o * 10) / 10}">${s}</g>`)

// ---- the body, front to side
const K = 1.12
const pelvis = shape(
  'M 958 1120 L 1202 1120 C 1220 1160 1246 1205 1246 1250 C 1246 1300 1238.4 1335 1232.4 1376 Q 1160 1300 1088 1290 Q 1080 1298 1072 1290 Q 1000 1300 932.2 1376 C 926.2 1335 914 1300 914 1250 C 914 1205 940 1160 958 1120 Z',
  'M 988 1124 L 1168 1124 Q 1176 1172 1160 1216 Q 1120 1266 1062 1272 Q 1004 1272 984 1244 Q 966 1214 971 1180 Q 976 1150 988 1124 Z',
  X,
  X,
  K,
)
const neck = shape(
  'M 1042 600 L 1042 692 Q 1040 724 1010 742 L 1010 800 L 1156 800 L 1156 742 Q 1124 724 1122 692 L 1122 600 Z',
  'M 1012 600 L 1026 700 Q 1026 736 1010 760 L 1010 800 L 1160 800 Q 1146 752 1122 728 Q 1106 700 1106 636 L 1060 616 Z',
  X,
  1050,
  K,
)
const neckShade = shape(
  'M 1042 600 L 1122 600 L 1122 668 Q 1082 700 1042 668 Z',
  'M 1014 596 L 1106 636 L 1106 690 Q 1056 676 1020 640 Z',
  X,
  1050,
  K,
)
const top = shape(
  'M 898 802 Q 906 754 955 746 L 1030 726 Q 1085 792 1140 726 L 1209 746 Q 1254 754 1262 802 L 1204 1140 L 956 1140 Z',
  'M 1096 744 Q 1158 746 1193 800 Q 1223 870 1205 940 Q 1176 1040 1172 1136 L 990 1136 L 994 1060 Z',
  X,
  1096,
  K,
)
const belt = shape(
  'M 957 1126 Q 1080 1138 1203 1126 L 1207 1158 Q 1080 1170 953 1158 Z',
  'M 984 1126 Q 1080 1136 1174 1126 L 1176 1158 Q 1080 1168 982 1158 Z',
  X,
  X,
  K,
)
const sideJacket =
  'M 1044 716 L 1112 726 Q 1154 744 1172 800 Q 1187 872 1167 948 Q 1158 1026 1154 1090 Q 1152 1112 1132 1112 L 1006 1112 Q 984 1112 985 1088 Q 992 1020 972 944 Q 948 856 966 796 Q 988 744 1044 716 Z'
const jacketL = shape(
  'M 856 836 C 856 776 890 752 947 744 L 1030 718 L 1046 712 L 1064 736 L 1032 1092 Q 1030 1112 1008 1112 L 938.2 1112 Q 913.2 1112 913.2 1086 L 895.2 980 C 889.2 920 858 880 856 836 Z',
  sideJacket,
  1046,
  1060,
  K,
)
const jacketR = shape(
  'M 1106 736 L 1120 712 L 1136 718 L 1217 744 C 1270 752 1304 776 1304 836 C 1302 880 1270.8 920 1266.8 980 L 1246.8 1086 Q 1246.8 1112 1221.8 1112 L 1152 1112 Q 1130 1112 1132 1092 Z',
  'M 1112 730 L 1124 734 Q 1154 752 1168 800 Q 1184 872 1164 948 Q 1154 1026 1150 1090 L 1140 1090 Q 1146 1010 1152 940 Q 1168 870 1154 800 Q 1140 756 1112 740 Z',
  1120,
  1116,
  K,
)
const jacketShade = shape(
  'M 856 836 C 856 776 890 752 947 744 L 961 741 L 943.2 1112 L 938.2 1112 Q 913.2 1112 913.2 1086 L 895.2 980 C 889.2 920 858 880 856 836 Z',
  'M 1044 716 Q 988 744 966 796 Q 948 856 972 944 Q 992 1020 985 1088 Q 984 1112 1006 1112 L 1026 1112 Q 1032 1014 1010 930 Q 994 840 1014 780 Q 1026 744 1050 722 Z',
  954,
  1044,
  K,
)
const hem = line('M 925.2 1088 L 1026 1088', 'M 997 1088 L 1142 1088', K),
  collar = line('M 951 760 L 1036 734 L 1052 754', 'M 1030 742 Q 1080 762 1124 752', K)
function torso(u) {
  const bx = lerp(1083, X + (1170 - X) * K, u),
    bw = lerp(46, 18, u)
  return {
    under: `<path d="${pelvis(u)}" fill="${PANTS}"/>${fade(1 - u * 2, '<path d="M 958 1120 L 1079 1120 L 1081 1294 Q 1076 1294 1072 1290 Q 1000 1300 932.2 1376 C 926.2 1335 914 1300 914 1250 C 914 1205 940 1160 958 1120 Z" fill="#000" fill-opacity=".07"/><path d="M 1098 1160 L 1098 1232 Q 1098 1250 1083 1254 M 1158 1160 Q 1170 1198 1236 1208 M 1002 1160 Q 990 1198 924 1208" fill="none" stroke="#766d65" stroke-width="4" stroke-linecap="round"/>')}${fade(u * 3 - 2, '<path d="M 1147 1160 Q 1136 1200 1093 1214" fill="none" stroke="#766d65" stroke-width="4" stroke-linecap="round"/>')}`,
    over: `<path d="${neck(u)}" fill="${SKIN}"/><path d="${neckShade(u)}" fill="#000" fill-opacity=".15"/><path d="${top(u)}" fill="${CREAM}"/>
 ${fade(1 - u * 2.5, '<path d="M 1000 760 Q 1085 830 1170 760 Q 1085 770 1000 760 Z" fill="#000" fill-opacity=".08"/>')}
 <path d="${belt(u)}" fill="#5a4334"/>${
   [
     [988, 1080],
     [1172, 1150],
   ].map(
     ([a, b]) =>
       `<rect x="${n1(lerp(a, b, u) - 8)}" y="1121" width="16" height="44" rx="5" fill="${PANTS}"/>`,
   )[0]
 }${fade(1 - u * 2, `<rect x="1164" y="1121" width="16" height="44" rx="5" fill="${PANTS}"/>`)}<rect x="${n1(bx - bw / 2)}" y="1124" width="${n1(bw)}" height="42" rx="8" fill="none" stroke="#d6ae62" stroke-width="8"/>
 <g data-tint="1"><path d="${jacketR(sm(u * 1.15))}" fill="${TINT}"/><path d="${jacketL(u)}" fill="${TINT}"/><path d="${jacketShade(u)}" fill="#000" fill-opacity=".08"/>
 <path d="${hem(u)}" fill="none" stroke="#000" stroke-opacity=".1" stroke-width="7" stroke-linecap="round"/><path d="${collar(u)}" fill="none" stroke="#000" stroke-opacity=".1" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
 ${fade(1 - u * 2, `<g transform="translate(${n1(90 * u)} 0)"><path d="M 1064 736 L 1000 860 L 1046 870 Z" fill="#e4e4e4"/><path d="M 1106 736 L 1176 862 L 1124 872 Z" fill="#e4e4e4"/></g>`)}</g>`,
  }
}

// ---- the head. A curl is [x,y,r] in front, then from the side; the front's right half goes behind the face
const sideX = (x) => (x < 1100 ? 1100 - (1100 - x) * 0.8 : x)
export const BACK = [
  [872, 355, 76, 900, 335, 84],
  [850, 485, 78, 864, 440, 84],
  [862, 620, 72, 872, 560, 84],
  [868, 580, 62, 862, 660, 76],
  [846, 652, 56, 862, 660, 76],
  [900, 710, 58, 918, 700, 78],
  [880, 720, 50, 990, 690, 72],
  [965, 265, 72, 985, 262, 84],
  [1080, 236, 80, 1080, 232, 78],
  [1195, 265, 72, 1168, 268, 64],
  [1288, 355, 76, 1130, 360, 60],
  [1310, 485, 78, 1110, 470, 60],
  [1298, 620, 72, 1150, 500, 30],
  [1292, 580, 64, 1140, 480, 30],
  [1316, 652, 58, 1150, 500, 20],
  [1260, 710, 58, 1150, 520, 8],
  [1282, 722, 52, 1150, 520, 8],
  [950, 500, 120, 940, 610, 100],
  [1210, 500, 110, 1100, 480, 60],
  [960, 640, 90, 940, 610, 100],
  [930, 640, 60, 1010, 610, 70],
  [920, 690, 50, 990, 690, 72],
  [1200, 620, 76, 1110, 500, 20],
]
export const FRONT = [
  [882, 380, 44, 915, 500, 100],
  [882, 400, 40, 864, 440, 84],
  [870, 430, 30, 1010, 500, 62],
  [866, 450, 24, 1004, 574, 54],
  [936, 336, 48, 985, 400, 118],
  [996, 318, 54, 1060, 300, 80],
  [1060, 308, 56, 1108, 340, 38],
  [1124, 312, 54, 1150, 326, 34],
  [1186, 326, 50, 1168, 268, 64],
  [1244, 350, 46, 1206, 318, 40],
  [1288, 384, 40, 1206, 318, 40],
  [980, 280, 60, 900, 335, 84],
  [1080, 262, 60, 1080, 232, 78],
  [1180, 280, 60, 1168, 268, 64],
  [920, 320, 50, 985, 262, 84],
]
const face = (() => {
  const f = []
  for (let a = 0; a < 360; a += 2) {
    const c = Math.cos(rad(a)),
      s = Math.sin(rad(a))
    let r = 1 / Math.hypot(c / 170, s / 188)
    const oy = 122 // the two ellipses of the front face as one outline round (1080,476)
    for (let q = r; q < 330; q += 1) if (((q * c) / 116) ** 2 + ((q * s - oy) / 72) ** 2 <= 1) r = q
    f.push([1080 + r * c, 476 + r * s])
  }
  const A = ring(f, 1150),
    B = ring(
      points(
        'M 1010 330 L 1190 316 Q 1232 366 1232 432 Q 1230 470 1236 494 Q 1262 526 1276 550 Q 1280 572 1247 575 Q 1242 582 1250 592 Q 1255 602 1247 607 Q 1251 618 1241 625 Q 1232 632 1236 642 Q 1245 654 1239 669 Q 1230 688 1205 686 Q 1172 681 1138 662 Q 1088 636 1050 590 L 1000 560 Z',
      ),
      1190,
    )
  return (u) => path(mix(A, B, u))
})()
const smile = shape(
  'M 995 572 Q 1080 680 1165 572 Q 1080 594 995 572 Z',
  'M 1247 602 Q 1204 604 1168 582 Q 1180 624 1238 622 Q 1246 614 1247 602 Z',
  1080,
  1208,
)
const teeth = shape(
  'M 1009 577 Q 1080 597 1151 577 Q 1080 642 1009 577 Z',
  'M 1247 602 Q 1204 604 1168 582 Q 1180 606 1245 611 Z',
  1080,
  1208,
)
const lip = line('M 995 572 Q 1080 594 1165 572', 'M 1164 578 Q 1204 602 1249 600'),
  nose = line('M 1062 542 Q 1080 560 1098 542', 'M 1238 560 Q 1236 570 1246 574')
const browL = line('M 954 398 Q 1004 368 1058 392', 'M 1146 388 Q 1178 362 1218 384')
/** How far the hair at (x, y) of the side head hangs from its place at phase w: only the ends, late. */
/** How much a point of the hair gives: nothing where it is rooted, most at the hanging ends. */
export const give = (x, y) => sm((y - 430) / 290) * clamp((1090 - x) / 150, 0, 1)
const swayAt = (x, y, w) => {
  const g = give(x, y)
  return [g * (9 * Math.cos(2 * w - 2.3) + 4 * Math.cos(w - 1)), g * 7 * Math.cos(2 * w - 1.7)]
}
/** A curl is rooted when it sits on the crown, the fringe or round the face (spec 07, 9.1). */
export const rooted = (x, y) => y <= 440 || x >= 1090
export function head(u0, rot, w, blink, hair = null) {
  const u = u0 // w: the hair's phase in the step
  const curl = ([ax, ay, ar, bx, by, br]) => {
    let x = bx,
      y = by
    const u = ax > 1190 && by < 530 && bx < 1160 ? sm(u0 * 1.7) : u0
    {
      const [dx, dy] = hair ? [give(x, y) * hair.x, give(x, y) * hair.y] : swayAt(x, y, w)
      x += dx
      y += dy
    }
    x = sideX(x)
    return `<circle cx="${n1(lerp(ax, x, u))}" cy="${n1(lerp(ay, y, u))}" r="${n1(lerp(ar, br, u))}"/>`
  }
  const eye = (ax, far) => {
    const cx = far ? lerp(1155, 1262, sm(u * 1.4)) : lerp(1005, 1180, u),
      k = far ? Math.max(0.02, 1 - u * 1.5) : 1,
      rx = lerp(46, 33, u) * k,
      ir = lerp(32, 21, u) * k,
      dx = lerp(far ? -5 : 5, 11, u) * k
    if (k <= 0.05) return ''
    const lid = `M ${n1(cx - rx - (far ? 0 : 14) * (1 - 0))} ${far ? 452 : lerp(444, 434, u)} L ${n1(cx - rx)} ${n1(lerp(452, 446, u))} Q ${n1(cx - rx * 0.1)} ${n1(lerp(396, 408, u))} ${n1(cx + rx * 0.95)} ${n1(lerp(452, 426, u))}${far ? ` L ${n1(cx + rx + 14 * k)} 444` : ''}`
    if (blink)
      return `<path d="M ${n1(cx - rx)} 470 Q ${n1(cx)} 506 ${n1(cx + rx)} 470" fill="none" stroke="#3a2214" stroke-width="10" stroke-linecap="round"/>`
    return `<ellipse cx="${n1(cx)}" cy="470" rx="${n1(rx)}" ry="${n1(lerp(55, 52, u))}" fill="#fff"/><ellipse cx="${n1(cx + dx)}" cy="472" rx="${n1(ir)}" ry="${n1(lerp(32, 33, u))}" fill="#5a3a22"/><ellipse cx="${n1(cx + dx * 1.3)}" cy="474" rx="${n1(lerp(15, 10, u) * k)}" ry="${n1(lerp(15, 16, u))}" fill="#1a1210"/><circle cx="${n1(cx + lerp(-8, 4, u) * k)}" cy="454" r="${n1(lerp(10, 9, u) * k)}" fill="#fff"/><path d="${lid}" fill="none" stroke="#3a2214" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`
  }
  const farK = Math.max(0, 1 - u * 1.5),
    s = lerp(1, 0.94, u)
  return `<g transform="translate(${n1(-14 * u)} ${n1(-2 * u)}) rotate(${rot.toFixed(2)} 1080 690) translate(1080 690) scale(${s}) translate(-1080 -690)">
 <clipPath id="face"><path d="${face(u)}"/></clipPath>
 <g fill="${HAIR}">${BACK.map((c) => curl(c)).join('')}</g><path d="${face(u)}" fill="${SKIN}"/>
 <g clip-path="url(#face)"><ellipse cx="${n1(lerp(985, 1146, u))}" cy="${n1(lerp(550, 556, u))}" rx="40" ry="22.5" fill="#f2a9a0" fill-opacity=".67"/>${farK > 0.05 ? `<ellipse cx="${n1(lerp(1175, 1270, sm(u * 1.4)))}" cy="550" rx="${n1(40 * farK)}" ry="22" fill="#f2a9a0" fill-opacity=".65"/>` : ''}
 ${eye(0, true)}${farK > 0.05 ? `<path d="M ${n1(lerp(1102, 1236, sm(u * 1.4)))} 392 Q ${n1(lerp(1156, 1254, sm(u * 1.4)))} 368 ${n1(lerp(1206, 1268, sm(u * 1.4)))} 398" fill="none" stroke="#3a2214" stroke-width="14" stroke-linecap="round"/>` : ''}
 <path d="${smile(u)}" fill="#5a1f24"/><path d="${teeth(u)}" fill="#fff"/><path d="${lip(u)}" fill="none" stroke="#c9605c" stroke-width="9.5" stroke-linecap="round"/></g>
 <path d="${nose(u)}" fill="none" stroke="#dd9f7a" stroke-width="${n1(lerp(9, 7, u))}" stroke-linecap="round"/>${eye(0, false)}<path d="${browL(u)}" fill="none" stroke="#3a2214" stroke-width="14" stroke-linecap="round"/>
 <path d="M 1237 673 Q 1228 688 1205 686 Q 1172 681 1138 662 Q 1088 636 1050 590 Q 1096 632 1146 652 Q 1196 676 1237 673 Z" fill="#000" fill-opacity="${n1(80 * sm(u * 3 - 2)) / 1000}"/><path d="M 1004 640 Q 1080 682 1156 640 Q 1080 662 1004 640 Z" fill="#000" fill-opacity="${n1(80 * (1 - sm(u * 3))) / 1000}"/>
 <g fill="${HAIR}">${FRONT.map((c) => curl(c)).join('')}</g><g fill="#000" fill-opacity=".09">${[
   [866, 600, 62, 900, 520, 64],
   [846, 652, 56, 944, 640, 56],
   [936, 336, 48, 960, 330, 50],
 ]
   .map((c) => curl(c))
   .join('')}</g></g>`
}

// ---- legs and shoes. A foot is {x,y,pitch,swing} of the ankle, x from the middle of the frame
const shoeF = {
  up: 'M -78.4 56 C -85.4 6 -62.6 -26 -34.4 -30 L 27.2 -30 C 57.1 -26 80 6 73 56 Z',
  sole: 'M -77.4 50 L 80 50 Q 85.3 84 65.1 84 L -54.6 84 Q -82.7 84 -77.4 50 Z',
  cap: 'M -61.6 56 Q -54.6 22 7 20 Q 68.6 22 73.9 56 Z',
}
const shoeS = {
  up: 'M -46 56 L -50 -4 Q -51 -28 -28 -30 L 16 -28 Q 46 -16 76 3 Q 122 18 144 40 Q 152 54 144 56 Z',
  sole: 'M 152 52 L -56 52 Q -61 82 -36 82 L 126 82 Q 158 80 152 52 Z',
  cap: 'M 144 40 Q 132 22 106 17 Q 112 36 108 56 L 144 56 Q 152 54 144 40 Z',
}
const shoe = Object.fromEntries(Object.keys(shoeF).map((k) => [k, shape(shoeF[k], shoeS[k], 0, 0)]))
function limb(f, hip, u, far, left = 0, isFar = false) {
  const an = { x: X + f.x, y: f.y }
  let dx = an.x - hip.x,
    dy = an.y - hip.y,
    d = Math.min(Math.hypot(dx, dy), (THIGH + SHIN) * 0.9995)
  const a = Math.acos(clamp((THIGH ** 2 + d * d - SHIN ** 2) / (2 * THIGH * d), -1, 1)),
    q = Math.atan2(dy, dx),
    mid = THIGH * Math.cos(a),
    out = THIGH * Math.sin(a) * u // from the front the knee bends toward the viewer
  const kn = {
    x: hip.x + mid * Math.cos(q) + out * Math.sin(q),
    y: hip.y + mid * Math.sin(q) - out * Math.cos(q),
  }
  const cuffAt = lerp(0.82, 0.86, u),
    c = { x: lerp(kn.x, an.x, cuffAt), y: lerp(kn.y, an.y, cuffAt) },
    sh = (Math.atan2(an.y - kn.y, an.x - kn.x) * 180) / Math.PI - 90
  const dark = Math.max(far * 10, left * 7),
    shade = (s) =>
      dark > 0
        ? `${s}${s.replace(/fill="[^"]+"/, `fill="#000" fill-opacity="${n1(dark) / 100}"`)}`
        : s
  const bend = Math.max(0, f.pitch) * (f.swing === undefined ? 1 : Math.max(0, 1 - f.swing * 3)) * u
  const body = `<path d="${shoe.up(u)}" fill="#fbf8f3"/><path d="${shoe.cap(u)}" fill="#ebe5db"/>${fade(1 - u * 2, '<path d="M -17 -16 L 22 -16 M -19 -4 L 24 -4 M -21 8 L 25 8" fill="none" stroke="#d9d1c5" stroke-width="8" stroke-linecap="round"/>')}${fade(u * 2 - 1, '<path d="M 28 -21 L 20 -5 M 45 -12 L 36 3 M 62 -3 L 52 11" fill="none" stroke="#d9d1c5" stroke-width="7" stroke-linecap="round"/>')}<path d="${shoe.sole(u)}" fill="#c9c1b5"/><path d="M ${n1(lerp(-75.7, -54, u))} 54 L ${n1(lerp(78, 150, u))} 54" stroke="#c8664c" stroke-width="8" stroke-linecap="round"/><path d="M ${n1(lerp(-68, -50, u))} 72 L ${n1(lerp(73, 142, u))} 72" stroke="#b3ab9e" stroke-width="4" stroke-linecap="round"/>${dark > 0 ? `<path d="${shoe.up(u)}" fill="#000" fill-opacity="${n1(Math.max(far * 9, left * 8)) / 100}"/><path d="${shoe.sole(u)}" fill="#000" fill-opacity="${n1(Math.max(far * 9, left * 8)) / 100}"/>` : ''}`
  const id = isFar ? 'f' : 'n',
    drawn = `<clipPath id="q${id}"><rect x="-300" y="-90" width="396" height="220"/></clipPath><clipPath id="r${id}"><rect x="93" y="-90" width="175" height="220"/></clipPath><g transform="translate(${n1(an.x)} ${n1(an.y)}) rotate(${n1(f.pitch * u)})"><g transform="rotate(${n1(-bend)} 96 80)"><g clip-path="url(#r${id})">${body}</g></g><g clip-path="url(#q${id})">${body}</g></g>`
  return `${taper(c, lerp(25, 34, u), an, lerp(25, 27, u), SKIN)}${drawn}${shade(taper(kn, lerp(64, 63, u), { x: lerp(kn.x, an.x, lerp(0.744, 0.86, u)), y: lerp(kn.y, an.y, lerp(0.744, 0.86, u)) }, lerp(52, 51, u), PANTS))}
 <g transform="translate(${n1(c.x)} ${n1(c.y)}) rotate(${n1(sh)})"><path d="M -57 -8 L 57 -8 L 58 30 Q 58 36 52 36 L -52 36 Q -58 36 -58 30 Z" fill="${far >= 0.5 ? '#857d75' : '#968d84'}"/><path d="M -55 -8 L 55 -8" stroke="#766d65" stroke-width="5" stroke-linecap="round"/></g>${u > 0.05 ? shade(taper({ x: hip.x - 26 * u, y: hip.y + 34 * u }, lerp(84, 93, u), { x: lerp(hip.x, kn.x, 0.62), y: lerp(hip.y, kn.y, 0.62) }, lerp(70, 76, u), PANTS)) : ''}${shade(taper(hip, lerp(84, 95, u), kn, 64, PANTS))}`
}

// ---- arms: shoulder, swing, elbow, hand; the hand from the front until halfway
const handF =
  'M -33.9 -14.8 L 33.9 -14.8 C 50.9 -6.4 59.4 8.5 61.5 27.6 L 61.5 86 Q 60 114 44 113 Q 34 118 15 118 Q 0 120 -16 117 Q -28 117 -34 108 Q -52 112 -60 94 L -66 32 C -62 8.5 -50.9 -6.4 -33.9 -14.8 Z'
const handS =
  'M -30 -16 L 30 -16 C 44 -4 48 10 50 34 L 47 74 C 42 94 30 102 12 102 L -14 102 C -36 100 -46 88 -46 68 L -46 30 C -46 10 -42 -4 -30 -16 Z'
const handL = shape(
    handF.replace(/(-?[\d.]+) (-?[\d.]+)/g, (m, a, b) => `${-a} ${b}`),
    handS,
    0,
    0,
  ),
  handR = shape(handF, handS, 0, 0)
function limbArm(sx, sw, bend, wrist, u, right, far) {
  const dk = (s) =>
      far > 0
        ? s + s.replace(/stroke="[^"]+"/, `stroke="#000" stroke-opacity="${n1(far * 16) / 100}"`)
        : s,
    h = right ? handR : handL,
    up = lerp(239, 226, u)
  const l = (y, w) =>
    `<g data-tint="1">${dk(`<line x1="0" y1="0" x2="0" y2="${n1(y)}" stroke="${TINT}" stroke-width="${n1(w)}" stroke-linecap="round"/>`)}</g>`
  return `<g transform="translate(${n1(sx)} ${n1(lerp(800, 836, u))}) rotate(${n1(sw)})"><g transform="translate(0 ${n1(up)}) rotate(${n1(bend)})">${taper({ x: 0, y: 0 }, 46, { x: 0, y: 228 }, 36, SKIN)}<g transform="translate(0 228) rotate(${n1(wrist)})"><path d="${h(u)}" fill="${SKIN}"/><path d="M ${right ? -22 : 22} 78 L ${right ? -22 : 22} 98 M 0 80 L 0 99" fill="none" stroke="#e9b996" stroke-width="4.2" stroke-linecap="round"/></g>${l(lerp(126, 124, u), 108)}</g>${l(lerp(236, 226, u), lerp(122, 120, u))}${right ? '' : fade(u * 3 - 2, '<g data-tint="1"><path d="M -36 60 Q -44 150 -40 214" fill="none" stroke="#000" stroke-opacity=".1" stroke-width="9" stroke-linecap="round"/></g>')}</g>`
}

// ---- the frames
export const INTRO = 20,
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
  return f.x + 96 * Math.cos(a) - 84 * Math.sin(a)
})()
export const D1 = 1168 - X + 96 - farBall,
  D2 = FLATX - (1008 - X)
const A = (q) => [
  28 * Math.cos(q - 0.15) + 4,
  -(11 - 9 * Math.cos(q - 0.6)),
  -26 * Math.cos(q),
  13 * Math.sin(q - 0.35) + 3,
]
export const HANG = [
  [10.8, -19.4, 0],
  [-12.7, 19.7, 0],
] // near and far arm in front
/** One moment: turn of the head and body, the feet, how much of the walk is in the body, the step's phase. */
function figure({ uh, ub, uf, near, far, go, p, blink, dip = 0, own = null }) {
  // own: a turn that is not into a walk gives the side view's hips, arms [swing, elbow, wrist, shift] and hair
  const w = 2 * Math.PI * p,
    bob = BOB(p) * go + dip,
    lean = (-2.4 + 1.4 * Math.cos(2 * w - 0.7)) * go
  const hn = { x: lerp(1008, X + (own ? own.hips[0] : hipX(p)), ub), y: HIP + bob + tilt(p) * go },
    hf = {
      x: lerp(1152, X + (own ? own.hips[1] : hipX(p + 0.5)), ub),
      y: HIP + bob + tilt(p + 0.5) * go,
    }
  const T = (s) =>
      `<g transform="translate(0 ${n1(bob)}) rotate(${lean.toFixed(2)} 1080 1190)">${s}</g>`,
    t = torso(ub)
  const mk = (i, a) => [
      lerp(HANG[i][0], a[0], go),
      lerp(HANG[i][1], a[1], go),
      lerp(0, a[3], go),
      a[2] * go,
    ],
    an = own ? own.arms[0] : mk(0, A(w)),
    af = own ? own.arms[1] : mk(1, A(w + Math.PI))
  const armN = limbArm(lerp(917, 1068 + an[3], ub), an[0], an[1], an[2], ub, false, (1 - ub) * 0.7),
    armF = limbArm(lerp(1243, 1068 + af[3], ub), af[0], af[1], af[2], ub, true, ub),
    front = ub < 0.2,
    side = ub >= 0.45
  const pelvisUnder = T(t.under),
    legs = limb(far, hf, uf[1], ub, 0, true) + limb(near, hn, uf[0], 0, 1 - ub)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2160" height="2160" viewBox="0 0 2160 2160">${front ? '' : T(armF)}${legs}${pelvisUnder}${side ? '' : T(armN)}${T(t.over)}${front ? T(armF) : ''}${T(head(uh, (1.2 - 1.0 * Math.cos(2 * w - 0.7) + 0.9 * Math.cos(2 * w - 1.9)) * go, w, blink, own?.hair))}${side ? T(armN) : ''}</svg>`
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
  const v = pitch < 0 ? -46 : 96,
    a = rad(pitch)
  return {
    x: ankle - X - root + v - (v * Math.cos(a) - 84 * Math.sin(a)),
    y: 2074 - (v * Math.sin(a) + 84 * Math.cos(a)),
    pitch,
  }
}
export function introAt(k) {
  const root = speedUp(k, INTRO, D1),
    p = (k - INTRO) / LOOP
  const g = foot(p)
  g.x += D1 - V * (INTRO - k) - root
  const t = sm5((k - 5) / (INTRO - 5)),
    lift = sm((k - 5) / 6) * (1 - sm((k - 11) / 9)),
    near = k <= 5 ? flat(1008, root) : blend({ ...flat(1008, root) }, g, t)
  near.y -= 34 * lift
  if (k > 5) near.pitch += 16 * lift
  const farPitch = p + 0.5 >= 0.14 ? foot(p + 0.5).pitch : 0,
    far = planted(1168, root, farPitch)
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
    dip: 10 * Math.sin(Math.PI * clamp(k / 12, 0, 1)) ** 2,
  }
}
export const STOP = 20
export function exitAt(j) {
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
    land = flat(1168 + D2, root),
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
    dip: 12 * Math.sin(Math.PI * clamp((j - 15) / 12, 0, 1)),
  }
}
/** Frame i of the action: the turn away, one stride, the turn back. The first and last are the home pose. */
export function frame(i) {
  if (i === 0 || i === INTRO + LOOP + EXIT - 1) return null
  if (i < INTRO) return figure(introAt(i))
  if (i < INTRO + LOOP) return walkFrame((i - INTRO) / LOOP)
  return figure(exitAt(i - INTRO - LOOP))
}
export const walkFrame = (p) => draw({ p, tint: TINT })
export const figureAt = figure
/** How far she has come at the start of frame i, in the drawing's pixels. */
export const travel = (i) =>
  i <= INTRO
    ? introAt(i).root
    : i <= INTRO + LOOP
      ? D1 + V * (i - INTRO)
      : D1 + STRIDE + exitAt(Math.min(i - INTRO - LOOP, EXIT)).root
/** What the build tools check on frame i: the contact point of a foot that is down, its lowest point, its joints. */
export function track(i) {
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
        d = Math.min(Math.hypot(X + f.x - hx, f.y - hy), 799.9)
      const a = rad(f.pitch),
        v = f.pitch < 0 ? -46 : 96,
        at = (x, y) => [
          f.x + X + x * Math.cos(a) - y * Math.sin(a),
          f.y + x * Math.sin(a) + y * Math.cos(a),
        ]
      return {
        down: f.down,
        contact: f.pitch < 0 ? 'heel' : 'ball',
        x: at(v, 84)[0],
        low: Math.max(at(-46, 84)[1], at(96, 84)[1]) - GROUND,
        pitch: f.pitch,
        knee:
          180 - (Math.acos((THIGH ** 2 + SHIN ** 2 - d * d) / (2 * THIGH * SHIN)) * 180) / Math.PI,
      }
    }
  return { near: read(m.near, 1008, p), far: read(m.far, 1152, p + 0.5) }
}
/** What the lesson checks read on frame i: posture, the turn of the upper body, the arms, the hair. */
export function body(i) {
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
      const [dx, dy] = swayAt(x, y, w)
      return { rooted: rooted(x, y), dx: dx * uh, dy: dy * uh }
    }),
  }
}
