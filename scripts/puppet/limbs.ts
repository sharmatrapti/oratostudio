// Limbs (spec 07, 9.1 "Motion rules", D17; WP 2.12): place the end of a limb and the joint
// follows. A limb is three parts of the drawing: an upper part whose pivot is the hip (or the
// shoulder), a lower part whose pivot is the knee (or the elbow), and an end part inside the
// lower one whose pivot is the point that is placed (the foot, the hand).
//
// The puppet is seen from the front, so a knee that bends comes toward the camera. The lower
// part keeps its drawn length and is carried whole to where the end must be; the upper part is
// not turned but redrawn each frame as a tapered span from the hip to the knee, which reads
// shorter the further the knee comes forward. A knee further from the hip than the upper part
// is long cannot be reached and is reported.
import type { PartPose, Pivot } from './puppet-svg.ts'

export interface LimbGeometry {
  /** Home positions, in the space of the group that holds the upper and lower parts. */
  hip: Pivot
  knee: Pivot
  end: Pivot
  hipRadius: number
  kneeRadius: number
  fill: string
  /** Extra darkening over the whole limb, 0..1 (the leg further from the camera). */
  shade: number
}

export interface LimbTarget {
  /** The end's offset from its home position, px: to screen right, and up. */
  side: number
  lift: number
  /** The lower part's turn about the knee, degrees clockwise. */
  turn: number
}

export interface Drawn {
  /** Drawn in place of the part's shapes. */
  svg: string
  /** The optional shading on top, hidden with the "shade" style. */
  shade: string
}

export interface LimbSolution {
  /** True when the limb is exactly in its drawn home pose: nothing is redrawn. */
  rest: boolean
  lower: Pick<PartPose, 'rotate' | 'x' | 'y'>
  /** Added to the end part's own turn so the foot stays level. */
  endRotate: number
  upperDrawn: Drawn
  capDrawn: Drawn
  /** Hip to knee on screen, and how far that is beyond the upper part's length (0 if in reach). */
  span: number
  beyond: number
}

const r1 = (n: number): number => Math.round(n * 10) / 10
const op = (n: number): number => Math.round(n * 1000) / 1000
const pt = (p: [number, number]): string => `${r1(p[0])} ${r1(p[1])}`
const poly = (ps: [number, number][]): string => 'M ' + ps.map(pt).join(' L ') + ' Z'

function arc(c: Pivot, r: number, from: number, to: number, steps: number): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const t = from + ((to - from) * i) / steps
    out.push([c.x + r * Math.cos(t), c.y + r * Math.sin(t)])
  }
  return out
}

/** A tapered span between two round ends, with its underside as a separate shadow shape. */
export function span(
  a: Pivot,
  ra: number,
  b: Pivot,
  rb: number,
): { outline: string; under: string } {
  const d = Math.hypot(b.x - a.x, b.y - a.y)
  if (d < 1e-6 || d <= Math.abs(ra - rb)) {
    // one end sits inside the other: the larger round end is all that shows
    const [c, r] = ra >= rb ? [a, ra] : [b, rb]
    return { outline: poly(arc(c, r, 0, 2 * Math.PI, 32)), under: '' }
  }
  const th = Math.atan2(b.y - a.y, b.x - a.x)
  const al = Math.acos((ra - rb) / d)
  const outline = poly([
    ...arc(b, rb, th - al, th + al, 18),
    ...arc(a, ra, th + al, th - al + 2 * Math.PI, 14),
  ])
  // the tangent side that is lower on the page takes the shadow
  const low = Math.sin(th + al) > Math.sin(th - al) ? th + al : th - al
  const inward = low === th + al ? th - Math.PI / 2 : th + Math.PI / 2
  const la: [number, number] = [a.x + ra * Math.cos(low), a.y + ra * Math.sin(low)]
  const lb: [number, number] = [b.x + rb * Math.cos(low), b.y + rb * Math.sin(low)]
  const under = poly([la, lb, [lb[0] + 28 * Math.cos(inward), lb[1] + 28 * Math.sin(inward)]])
  return { outline, under }
}

/**
 * Solve one limb for one frame. `group` is how far the group holding the limb has moved from
 * home (the hips dropping, a hop); the end is placed in the space that group moves in, so a
 * target of zero keeps the foot where it stands whatever the hips do.
 */
export function solveLimb(g: LimbGeometry, group: Pivot, t: LimbTarget): LimbSolution {
  const rad = (t.turn * Math.PI) / 180
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const vx = g.end.x - g.knee.x
  const vy = g.end.y - g.knee.y
  // where the end must be, then the knee the lower part's length away from it
  const fx = g.end.x + t.side
  const fy = g.end.y - t.lift
  const kx = fx - (c * vx - s * vy)
  const ky = fy - (s * vx + c * vy)
  const lower = { rotate: t.turn, x: kx - g.knee.x - group.x, y: ky - g.knee.y - group.y }
  // the knee as the upper part sees it, inside the moved group
  const k: Pivot = { x: kx - group.x, y: ky - group.y }
  const length = Math.hypot(g.knee.x - g.hip.x, g.knee.y - g.hip.y)
  const reach = Math.hypot(k.x - g.hip.x, k.y - g.hip.y)
  const rest = Math.hypot(k.x - g.knee.x, k.y - g.knee.y) < 0.01 && Math.abs(t.turn) < 0.01
  const bent = Math.max(0, Math.min(1, 1 - reach / length))
  const { outline, under } = span(g.hip, g.hipRadius, k, g.kneeRadius)
  const dark = (d: string): string =>
    g.shade > 0 ? `<path d="${d}" fill="#000000" fill-opacity="${op(g.shade)}"/>` : ''
  const upperDrawn: Drawn = {
    svg: `<path d="${outline}" fill="${g.fill}"/>`,
    shade:
      (under ? `<path d="${under}" fill="#000000" fill-opacity="${op(0.1 * bent)}"/>` : '') +
      dark(outline),
  }
  // the joint, drawn over the top of the lower part: a round cap with a shadow under its rim
  const lo = Math.acos(Math.min(1, 60 / g.kneeRadius))
  const hi = Math.PI - lo
  const rim = poly([
    ...arc(g.knee, g.kneeRadius, lo, hi, 12),
    ...arc({ x: g.knee.x, y: g.knee.y + 16 }, g.kneeRadius - 4, hi, lo, 12),
  ])
  const cap = poly(arc(g.knee, g.kneeRadius, 0, 2 * Math.PI, 32))
  const capDrawn: Drawn = {
    svg: `<path d="${cap}" fill="${g.fill}"/>`,
    shade: `<path d="${rim}" fill="#000000" fill-opacity="${op(0.1 * bent)}"/>` + dark(cap),
  }
  return {
    rest,
    lower,
    endRotate: -t.turn,
    upperDrawn,
    capDrawn,
    span: reach,
    beyond: Math.max(0, reach - length),
  }
}
