// Follow-through (spec 07, 9.1 "Motion rules", D17; WP 2.12): a joint does not snap to its keyed
// turn, it is pulled toward it by a damped spring, so it lags a little, overshoots and settles.
// A heavy part answers slowly, a light one quickly. The keys stay the design; this only shapes
// how the joint gets there. It is worked out when the character is built and baked into the
// frames, so the same keys always give the same frames.

export interface FollowSpring {
  /** Pull toward the target per frame, 0..1. */
  stiffness: number
  /** Share of the speed kept each frame, 0..1. */
  damping: number
}

/**
 * The spring for a part of a given weight (percent of body mass, as in a body-segment table: a
 * hand about 0.6, a forearm 1.7, an upper arm 3, a head 8, the trunk 50). A light part reaches
 * its key in about three frames and a heavy one in about five; both pass it by 7 or 8 percent
 * and settle.
 */
export function springFor(weight: number): FollowSpring {
  const heft = Math.min(2, Math.log10(1 + Math.max(0, weight)))
  return { stiffness: 0.72 - 0.19 * heft, damping: 0.42 + 0.05 * heft }
}

export interface FollowOptions {
  /** The loop as indices into the track, both ends included; it must come out periodic. */
  loop?: [number, number]
  /** Frames over which the spring fades in after the first frame and out before the last. */
  settle?: number
  /** Per frame, how much of the spring applies: 0 where the part must hold to its keys. */
  free?: number[]
  /** How much of the spring's effect is kept overall: 0 none, 1 all of it. */
  strength?: number
}

function run(
  target: number[],
  from: number,
  to: number,
  s: FollowSpring,
  state: { x: number; v: number },
  out: number[],
): void {
  for (let i = from; i <= to; i++) {
    state.v = (state.v + (target[i]! - state.x) * s.stiffness) * s.damping
    state.x += state.v
    out[i] = state.x
  }
}

/**
 * One channel's keyed values per frame, followed through the spring. The first and last frames
 * come out exactly as keyed (the home pose), and the loop's last frame flows into its first as
 * the keys' own loop does.
 */
export function follow(target: number[], s: FollowSpring, opts: FollowOptions = {}): number[] {
  const n = target.length
  if (n === 0) return []
  const out = new Array<number>(n)
  const state = { x: target[0]!, v: 0 }
  const loop = opts.loop
  if (loop && loop[1] > loop[0]) {
    const [l0, l1] = loop
    if (l0 > 0) run(target, 0, l0 - 1, s, state, out)
    // run the loop until it repeats itself: what a viewer sees from its second turn on
    let entry = 0
    for (let pass = 0; pass < 8; pass++) {
      run(target, l0, l1, s, state, out)
      if (pass === 0) entry = out[l0]!
    }
    // the intro was heading for the loop's first turn; ease it onto the settled loop
    const gap = out[l0]! - entry
    const m = Math.min(8, l0)
    for (let i = l0 - m; i < l0; i++) {
      const t = (i - (l0 - m) + 1) / (m + 1)
      out[i]! += gap * t * t * (3 - 2 * t)
    }
    if (l1 < n - 1) run(target, l1 + 1, n - 1, s, state, out)
  } else {
    run(target, 0, n - 1, s, state, out)
  }
  const settle = Math.max(1, opts.settle ?? 6)
  for (let i = 0; i < n; i++) {
    const env = Math.max(0, Math.min(1, i / settle, (n - 1 - i) / settle))
    const w = env * (opts.free?.[i] ?? 1) * (opts.strength ?? 1)
    out[i] = target[i]! + (out[i]! - target[i]!) * w
  }
  return out
}
