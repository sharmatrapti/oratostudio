/* global URL */
// Nikki seen from the side, walking (WP 2.14): draw({p}) is the moment p (0 to 1) of one stride,
// solved from measured human walking (gait.mjs, fit.json). turn.mjs adds the turns and is what
// actions.yaml names.
import { readFileSync } from 'node:fs'
import { gait, THIGH, SHIN, SOLE, GROUND, HIP } from './gait.mjs'
const FIT = JSON.parse(readFileSync(new URL('./fit.json', import.meta.url), 'utf8'))
export const STRIDE = FIT.STRIDE
export const SKIN = '#f6cfae',
  HAIR = '#4a2c1a',
  PANTS = '#8a8178',
  CREAM = '#f3e8d2'
const X = 1080
const lerp = (a, b, t) => a + (b - a) * t,
  sm = (t) => t * t * (3 - 2 * t),
  clamp = (v, a, b) => Math.min(b, Math.max(a, v))
// taper: one outline round two circles
export function taper(a, ra, b, rb, fill) {
  const d = Math.hypot(b.x - a.x, b.y - a.y),
    t = Math.atan2(b.y - a.y, b.x - a.x),
    k = Math.acos(clamp((ra - rb) / d, -1, 1))
  const p = (c, r, g) =>
    `${(c.x + r * Math.cos(g)).toFixed(1)} ${(c.y + r * Math.sin(g)).toFixed(1)}`
  return `<path d="M ${p(a, ra, t + k)} L ${p(b, rb, t + k)} A ${rb} ${rb} 0 0 0 ${p(b, rb, t - k)} L ${p(a, ra, t - k)} A ${ra} ${ra} 0 1 0 ${p(a, ra, t + k)} Z" fill="${fill}"/>`
}
export const { foot, bob: BOB, hipX, tilt, state } = gait(FIT.v, FIT.STRIDE)
export let worst = 0
export function leg(p, hip, far, still, own) {
  const f = own ?? (still ? { x: 0, y: GROUND - SOLE, pitch: 0 } : foot(p)),
    an = { x: X + f.x, y: f.y }
  let dx = an.x - hip.x,
    dy = an.y - hip.y,
    d = Math.hypot(dx, dy)
  worst = Math.max(worst, d / (THIGH + SHIN))
  d = Math.min(d, (THIGH + SHIN) * 0.9995)
  const a = Math.acos(clamp((THIGH ** 2 + d * d - SHIN ** 2) / (2 * THIGH * d), -1, 1)),
    t = Math.atan2(dy, dx) - a // knee forward (screen right)
  const kn = { x: hip.x + THIGH * Math.cos(t), y: hip.y + THIGH * Math.sin(t) },
    sh = (Math.atan2(an.y - kn.y, an.x - kn.x) * 180) / Math.PI - 90
  const cuffAt = 0.86,
    c = { x: lerp(kn.x, an.x, cuffAt), y: lerp(kn.y, an.y, cuffAt) }
  const bend = Math.max(0, f.pitch) * (f.swing === undefined ? 1 : Math.max(0, 1 - f.swing * 3))
  const body = `
 <path d="M 1214 2046 L 1218 1986 Q 1219 1962 1196 1960 L 1152 1962 Q 1122 1974 1092 1993 Q 1046 2008 1024 2030 Q 1016 2044 1024 2046 Z" fill="#fbf8f3"/><path d="M 1214 2046 L 1216 2016 Q 1120 2030 1030 2034 Q 1018 2044 1024 2046 Z" fill="#000" fill-opacity=".07"/><path d="M 1024 2030 Q 1036 2012 1062 2007 Q 1056 2026 1060 2046 L 1024 2046 Q 1016 2044 1024 2030 Z" fill="#ebe5db"/><path d="M 1203 1964 Q 1217 1966 1217 1984 L 1217 2004 L 1206 2004 Z" fill="#e0d8cc"/><path d="M 1140 1969 L 1148 1985 M 1123 1978 L 1132 1993 M 1106 1987 L 1116 2001" fill="none" stroke="#d9d1c5" stroke-width="7" stroke-linecap="round"/><path d="M 1016 2042 L 1224 2042 Q 1229 2072 1204 2072 L 1042 2072 Q 1010 2070 1016 2042 Z" fill="#c9c1b5"/><path d="M 1018 2045 L 1222 2045" fill="none" stroke="#c8664c" stroke-width="8" stroke-linecap="round"/><path d="M 1026 2062 L 1218 2062" fill="none" stroke="#b3ab9e" stroke-width="4" stroke-linecap="round"/>
 ${far ? '<path d="M 1214 2046 L 1218 1986 Q 1219 1962 1196 1960 L 1152 1962 Q 1122 1974 1092 1993 Q 1046 2008 1024 2030 L 1016 2042 Q 1010 2070 1042 2072 L 1204 2072 Q 1229 2072 1224 2042 Z" fill="#000" fill-opacity=".09"/>' : ''}`
  const id = far ? 'f' : 'n',
    shoe = `<clipPath id="h${id}"><rect x="1072" y="1900" width="260" height="220"/></clipPath><clipPath id="t${id}"><rect x="900" y="1900" width="175" height="220"/></clipPath><g transform="translate(${an.x} ${an.y}) rotate(${f.pitch}) scale(-1 1) translate(-1168 -1990)"><g transform="rotate(${bend} 1072 2070)"><g clip-path="url(#t${id})">${body}</g></g><g clip-path="url(#h${id})">${body}</g></g>`
  const shade = far
    ? (s) => `${s}${s.replace(/fill="[^"]+"/, 'fill="#000" fill-opacity=".1"')}`
    : (s) => s
  return `${taper(c, 34, an, 27, SKIN)}${shoe}${shade(taper(kn, 63, c, 51, PANTS))}
 <g transform="translate(${c.x} ${c.y}) rotate(${sh})"><path d="M -57 -8 L 57 -8 L 58 30 Q 58 36 52 36 L -52 36 Q -58 36 -58 30 Z" fill="${far ? '#857d75' : '#968d84'}"/><path d="M -55 -8 L 55 -8" stroke="#766d65" stroke-width="5" stroke-linecap="round"/></g>${shade(taper({ x: hip.x - 26, y: hip.y + 34 }, 93, { x: lerp(hip.x, kn.x, 0.62), y: lerp(hip.y, kn.y, 0.62) }, 76, PANTS))}${shade(taper(hip, 95, kn, 64, PANTS))}`
}
export function arm(sw, bend, far, tint, shift = 0, wrist = 0, fist = false) {
  const sx = 1068 + shift,
    sy = 836
  const openHand = `<g transform="translate(0 228) rotate(${wrist})"><path d="M -30 -16 L 30 -16 C 44 -4 48 14 47 34 L 44 74 C 42 94 30 102 12 102 L -14 102 C -36 100 -46 88 -46 68 L -46 30 C -46 10 -42 -4 -30 -16 Z" fill="${SKIN}"/><path d="M 22 6 C 44 14 54 36 48 66 A 14 14 0 0 1 21 62 L 14 30 Z" fill="${SKIN}"/><path d="M 14 32 Q 17 52 22 66 M -20 78 L -20 98 M 2 80 L 2 99" fill="none" stroke="#e9b996" stroke-width="4.2" stroke-linecap="round"/></g>`
  const hand = !fist
    ? openHand
    : `<g transform="translate(0 228) rotate(${wrist})"><path d="M -30 -16 L 30 -16 Q 46 -8 47 14 L 47 52 Q 46 80 20 82 L -22 82 Q -46 80 -46 54 L -46 14 Q -46 -8 -30 -16 Z" fill="${SKIN}"/><path d="M 12 38 Q 40 34 50 50 Q 54 68 36 72 L 8 70 Q -4 54 12 38 Z" fill="${SKIN}"/><path d="M 12 40 Q 36 37 47 50 M -22 60 L -22 80 M 0 62 L 0 81 M -40 34 Q -10 44 10 40" fill="none" stroke="#e9b996" stroke-width="4.2" stroke-linecap="round"/></g>`
  const dk = far
    ? (s) => s + s.replace(/stroke="[^"]+"/, 'stroke="#000" stroke-opacity=".16"')
    : (s) => s
  return `<g transform="translate(${sx} ${sy}) rotate(${sw})"><g transform="translate(0 226) rotate(${bend})">${taper({ x: 0, y: 0 }, 46, { x: 0, y: 228 }, 36, SKIN)}${hand}<g data-tint="1">${dk(`<line x1="0" y1="0" x2="0" y2="124" stroke="${tint}" stroke-width="108" stroke-linecap="round"/>`)}</g></g><g data-tint="1">${dk(`<line x1="0" y1="0" x2="0" y2="226" stroke="${tint}" stroke-width="120" stroke-linecap="round"/>`)}${far ? '' : `<path d="M -36 60 Q -44 150 -40 214" fill="none" stroke="#000" stroke-opacity=".1" stroke-width="9" stroke-linecap="round"/>`}</g></g>`
}
let HW = null
let HO = null // the hair's own offset in a posed frame
// rooted hair: crown, fringe and sides are fixed to the head; only the hanging ends give, a little and late
const c = (x, y, r) => {
  if (HW !== null) {
    const u = sm(clamp((y - 430) / 290, 0, 1)) * clamp((1090 - x) / 150, 0, 1)
    x += u * (9 * Math.cos(2 * HW - 2.3) + 4 * Math.cos(HW - 1))
    y += u * 7 * Math.cos(2 * HW - 1.7)
  }
  if (HO) {
    const u = sm(clamp((y - 430) / 290, 0, 1)) * clamp((1090 - x) / 150, 0, 1)
    x += u * HO.x
    y += u * HO.y
  }
  if (x < 1100) x = 1100 - (1100 - x) * 0.8
  return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}"/>`
}
function head0(tilt) {
  return `<g transform="translate(-14 -2) rotate(${tilt} 1080 690) translate(1080 690) scale(0.94) translate(-1080 -690)">
 <g fill="${HAIR}">${c(872, 560, 84) + c(862, 660, 76) + c(918, 700, 78) + c(990, 690, 72) + c(940, 610, 100) + c(1010, 610, 70)}</g>
 <path d="M 1010 330 L 1190 316 Q 1232 366 1232 432 Q 1230 470 1236 494 Q 1262 526 1276 550 Q 1280 572 1247 575 Q 1242 582 1250 592 Q 1255 602 1247 607 Q 1251 618 1241 625 Q 1232 632 1236 642 Q 1245 654 1239 669 Q 1230 688 1205 686 Q 1172 681 1138 662 Q 1088 636 1050 590 L 1000 560 Z" fill="${SKIN}"/>
 <path d="M 1237 673 Q 1228 688 1205 686 Q 1172 681 1138 662 Q 1088 636 1050 590 Q 1096 632 1146 652 Q 1196 676 1237 673 Z" fill="#000" fill-opacity=".08"/>
 <ellipse cx="1146" cy="556" rx="40" ry="23" fill="#f2a9a0" fill-opacity=".7"/>
 <path d="M 1247 602 Q 1204 604 1168 582 Q 1180 624 1238 622 Q 1246 614 1247 602 Z" fill="#5a1f24"/><path d="M 1247 602 Q 1204 604 1168 582 Q 1180 606 1245 611 Z" fill="#fff"/><path d="M 1249 600 Q 1204 602 1164 578" fill="none" stroke="#c9605c" stroke-width="9" stroke-linecap="round"/>
 <path d="M 1246 574 Q 1236 570 1238 560" fill="none" stroke="#dd9f7a" stroke-width="7" stroke-linecap="round"/>
 <ellipse cx="1180" cy="470" rx="33" ry="52" fill="#fff"/><ellipse cx="1191" cy="471" rx="21" ry="33" fill="#5a3a22"/><ellipse cx="1195" cy="473" rx="10" ry="16" fill="#1a1210"/><circle cx="1184" cy="455" r="9" fill="#fff"/>
 <path d="M 1140 446 Q 1164 408 1206 424 M 1146 440 L 1126 432" fill="none" stroke="#3a2214" stroke-width="9" stroke-linecap="round"/>
 <path d="M 1146 388 Q 1178 362 1218 384" fill="none" stroke="#3a2214" stroke-width="14" stroke-linecap="round"/>
 <g fill="${HAIR}">${c(1080, 232, 78) + c(985, 262, 84) + c(900, 335, 84) + c(864, 440, 84) + c(1168, 268, 64) + c(1206, 318, 40) + c(985, 400, 118) + c(915, 500, 100) + c(1150, 326, 34) + c(1108, 340, 38) + c(1010, 500, 62) + c(1004, 574, 54) + c(1060, 300, 80)}</g>
 <g fill="#000" fill-opacity=".09">${c(900, 520, 64) + c(944, 640, 56) + c(960, 330, 50)}</g></g>`
}
export function draw({ p = 0, still = false, tint = '#2f6fe4', bg = '' }) {
  HW = still ? null : 2 * Math.PI * p
  HO = null
  const w = 2 * Math.PI * p,
    bob = still ? 0 : BOB(p),
    hip = { x: X, y: HIP + bob }
  const lean = still ? -2 : -2.4 + 1.4 * Math.cos(2 * w - 0.7)
  const A = (q) => [
    28 * Math.cos(q - 0.15) + 4,
    -(11 - 9 * Math.cos(q - 0.6)),
    -26 * Math.cos(q),
    13 * Math.sin(q - 0.35) + 3,
  ]
  const [n1, n2, n3, n4] = A(w),
    [f1, f2, f3, f4] = A(w + Math.PI)
  const nearArm = still ? arm(4, -10, false, tint) : arm(n1, n2, false, tint, n3, n4),
    farArm = still ? arm(-2, -10, true, tint) : arm(f1, f2, true, tint, f3, f4)
  const tw = still ? 0 : +(9 * Math.cos(w)).toFixed(1),
    hem = still ? 0 : +(6 * Math.cos(2 * w - 1.8)).toFixed(1)
  const T = (s) => `<g transform="translate(0 ${bob}) rotate(${lean} 1080 1190)">${s}</g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2160" height="2160" viewBox="0 0 2160 2160">${bg ? `<rect width="2160" height="2160" fill="${bg}"/>` : ''}
 ${T(farArm)}${leg(p + 0.5, still ? hip : { x: X + hipX(p + 0.5), y: hip.y + tilt(p + 0.5) }, true, still)}${leg(p, still ? hip : { x: X + hipX(p), y: hip.y + tilt(p) }, false, still)}
 ${T(`<g transform="translate(1080 0) scale(1.12 1) translate(-1080 0)"><path d="M 988 1124 L 1168 1124 Q 1176 1172 1160 1216 Q 1120 1266 1062 1272 Q 1004 1272 984 1244 Q 966 1214 971 1180 Q 976 1150 988 1124 Z" fill="${PANTS}"/><path d="M 1140 1160 Q 1130 1200 1092 1214" fill="none" stroke="#766d65" stroke-width="4" stroke-linecap="round"/>
 <path d="M 1012 600 L 1026 700 Q 1026 736 1010 760 L 1010 800 L 1160 800 Q 1146 752 1122 728 Q 1106 700 1106 636 Z" fill="${SKIN}"/><path d="M 1014 596 L 1106 636 L 1106 690 Q 1056 676 1020 640 Z" fill="#000" fill-opacity=".14"/>
 <path d="M 1096 744 Q 1158 746 ${1184 + tw} 800 Q ${1214 + tw} 870 ${1196 + tw} 940 Q 1176 1040 1172 1136 L 990 1136 L 994 1060 Z" fill="${CREAM}"/>
 <path d="M 984 1126 Q 1080 1136 1174 1126 L 1176 1158 Q 1080 1168 982 1158 Z" fill="#5a4334"/><rect x="1064" y="1121" width="16" height="44" rx="5" fill="${PANTS}"/><path d="M 1160 1124 L 1176 1124 L 1178 1164 L 1160 1164" fill="none" stroke="#d6ae62" stroke-width="8"/>
 <g data-tint="1"><path d="M 1044 716 L 1112 726 Q 1154 744 1172 800 Q ${1196 - tw} 872 ${1176 - tw} 948 Q ${1158 + hem} 1026 ${1154 + hem} 1090 Q ${1152 + hem} 1112 ${1132 + hem} 1112 L ${1006 + hem} 1112 Q ${984 + hem} 1112 ${985 + hem} 1088 Q 992 1020 972 944 Q 948 856 966 796 Q 988 744 1044 716 Z" fill="${tint}"/>
 <path d="M 1044 716 Q 988 744 966 796 Q 948 856 972 944 Q 992 1020 ${985 + hem} 1088 Q ${984 + hem} 1112 ${1006 + hem} 1112 L ${1026 + hem} 1112 Q 1032 1014 1010 930 Q 994 840 1014 780 Q 1026 744 1050 722 Z" fill="#000" fill-opacity=".08"/>
 <path d="M ${997 + hem} 1088 L ${1142 + hem} 1088" stroke="#000" stroke-opacity=".12" stroke-width="7" stroke-linecap="round"/><path d="M 1030 742 Q 1080 762 1124 752" fill="none" stroke="#000" stroke-opacity=".12" stroke-width="7" stroke-linecap="round"/></g></g>`)}
 ${T(head0(still ? 0 : 1.2 - 1.0 * Math.cos(2 * w - 0.7) + 0.9 * Math.cos(2 * w - 1.9), still ? 0 : 5 * Math.cos(2 * w - 1.6)))}${T(nearArm)}</svg>`
}
/** Her side view posed by hand, for an action that is not a walk: hips, lean, shoulder turn, arms, feet, face. */
export function pose(P) {
  HW = null
  HO = P.hair ?? null
  const tint = P.tint ?? '#2f6fe4',
    bg = P.bg ?? '',
    hip = { x: X + P.hx, y: HIP + P.hy },
    lean = P.lean,
    tw = +(9 * P.tw).toFixed(1),
    hem = +(P.hem ?? 0).toFixed(1)
  const fist = P.fist > 0.5
  const nearArm = arm(P.n[0], P.n[1], false, tint, 60 * P.tw, P.n[2], fist),
    farArm = arm(P.f[0], P.f[1], true, tint, -60 * P.tw, P.f[2], fist)
  const T = (s) =>
    `<g transform="translate(${P.hx.toFixed(1)} ${P.hy.toFixed(1)}) rotate(${lean.toFixed(2)} 1080 1190)">${s}</g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2160" height="2160" viewBox="0 0 2160 2160">${bg ? `<rect width="2160" height="2160" fill="${bg}"/>` : ''}
 ${T(farArm)}${leg(0, hip, true, false, P.ff)}${leg(0, hip, false, false, P.nf)}
 ${T(`<g transform="translate(1080 0) scale(1.12 1) translate(-1080 0)"><path d="M 988 1124 L 1168 1124 Q 1176 1172 1160 1216 Q 1120 1266 1062 1272 Q 1004 1272 984 1244 Q 966 1214 971 1180 Q 976 1150 988 1124 Z" fill="${PANTS}"/><path d="M 1140 1160 Q 1130 1200 1092 1214" fill="none" stroke="#766d65" stroke-width="4" stroke-linecap="round"/>
 <path d="M 1012 600 L 1026 700 Q 1026 736 1010 760 L 1010 800 L 1160 800 Q 1146 752 1122 728 Q 1106 700 1106 636 Z" fill="${SKIN}"/><path d="M 1014 596 L 1106 636 L 1106 690 Q 1056 676 1020 640 Z" fill="#000" fill-opacity=".14"/>
 <path d="M 1096 744 Q 1158 746 ${1184 + tw} 800 Q ${1214 + tw} 870 ${1196 + tw} 940 Q 1176 1040 1172 1136 L 990 1136 L 994 1060 Z" fill="${CREAM}"/>
 <path d="M 984 1126 Q 1080 1136 1174 1126 L 1176 1158 Q 1080 1168 982 1158 Z" fill="#5a4334"/><rect x="1064" y="1121" width="16" height="44" rx="5" fill="${PANTS}"/><path d="M 1160 1124 L 1176 1124 L 1178 1164 L 1160 1164" fill="none" stroke="#d6ae62" stroke-width="8"/>
 <g data-tint="1"><path d="M 1044 716 L 1112 726 Q 1154 744 1172 800 Q ${1196 - tw} 872 ${1176 - tw} 948 Q ${1158 + hem} 1026 ${1154 + hem} 1090 Q ${1152 + hem} 1112 ${1132 + hem} 1112 L ${1006 + hem} 1112 Q ${984 + hem} 1112 ${985 + hem} 1088 Q 992 1020 972 944 Q 948 856 966 796 Q 988 744 1044 716 Z" fill="${tint}"/>
 <path d="M 1044 716 Q 988 744 966 796 Q 948 856 972 944 Q 992 1020 ${985 + hem} 1088 Q ${984 + hem} 1112 ${1006 + hem} 1112 L ${1026 + hem} 1112 Q 1032 1014 1010 930 Q 994 840 1014 780 Q 1026 744 1050 722 Z" fill="#000" fill-opacity=".08"/>
 <path d="M ${997 + hem} 1088 L ${1142 + hem} 1088" stroke="#000" stroke-opacity=".12" stroke-width="7" stroke-linecap="round"/><path d="M 1030 742 Q 1080 762 1124 752" fill="none" stroke="#000" stroke-opacity=".12" stroke-width="7" stroke-linecap="round"/></g></g>`)}
 ${T(head(P.head, P.face))}${T(nearArm)}</svg>`
}

// ---- faces: the resting smile, a set face for effort, a shout
const MOUTH =
  '<path d="M 1247 602 Q 1204 604 1168 582 Q 1180 624 1238 622 Q 1246 614 1247 602 Z" fill="#5a1f24"/><path d="M 1247 602 Q 1204 604 1168 582 Q 1180 606 1245 611 Z" fill="#fff"/><path d="M 1249 600 Q 1204 602 1164 578" fill="none" stroke="#c9605c" stroke-width="9" stroke-linecap="round"/>'
const BROW =
  '<path d="M 1146 388 Q 1178 362 1218 384" fill="none" stroke="#3a2214" stroke-width="14" stroke-linecap="round"/>'
const LID =
  '<path d="M 1140 446 Q 1164 408 1206 424 M 1146 440 L 1126 432" fill="none" stroke="#3a2214" stroke-width="9" stroke-linecap="round"/>'
const LIPS =
  'Q 1242 582 1250 592 Q 1255 602 1247 607 Q 1251 618 1241 625 Q 1232 632 1236 642 Q 1245 654 1239 669'
const FACE = '<path d="M 1010 330 L 1190 316'
function head(tilt, face = 'smile') {
  let s = head0(tilt)
  if (face === 'smile') return s
  for (const part of [MOUTH, BROW, LID, LIPS, FACE])
    if (!s.includes(part)) throw new Error('the head drawing changed: ' + part.slice(0, 40))
  const brow =
    '<path d="M 1142 384 Q 1180 376 1224 404" fill="none" stroke="#3a2214" stroke-width="15" stroke-linecap="round"/>'
  if (face === 'focus') {
    // brows down toward the nose, the upper lid a little lower, the mouth set in a level line
    s = s
      .replace(BROW, brow)
      .replace(
        LID,
        `<path d="M 1138 452 Q 1166 424 1214 438 L 1218 408 L 1136 408 Z" fill="${SKIN}"/><path d="M 1140 452 Q 1166 424 1212 438 M 1146 446 L 1126 440" fill="none" stroke="#3a2214" stroke-width="9" stroke-linecap="round"/>`,
      )
      .replace(
        MOUTH,
        '<path d="M 1249 603 Q 1214 607 1180 601" fill="none" stroke="#c9605c" stroke-width="9" stroke-linecap="round"/>',
      )
  } else {
    // the shout: the lips part in the outline, the inside of the mouth shows through, the brows stay down
    s = s
      .replace(BROW, brow)
      .replace(
        MOUTH,
        '<path d="M 1246 597 Q 1214 600 1190 609" fill="none" stroke="#c9605c" stroke-width="8" stroke-linecap="round"/><path d="M 1192 614 Q 1212 634 1237 646" fill="none" stroke="#c9605c" stroke-width="8" stroke-linecap="round"/>',
      )
      .replace(
        LIPS,
        'Q 1242 582 1251 588 Q 1256 595 1247 599 Q 1206 602 1186 610 Q 1204 632 1236 645 Q 1246 648 1244 656 Q 1241 662 1239 669',
      )
      .replace(
        FACE,
        '<path d="M 1242 599 L 1184 610 L 1236 647 Z" fill="#5a1f24"/><path d="M 1241 601 L 1202 607 L 1208 615 L 1240 611 Z" fill="#fff"/><path d="M 1204 624 Q 1222 622 1236 640 L 1214 632 Z" fill="#e8848a"/>' +
          FACE,
      )
  }
  return s
}
