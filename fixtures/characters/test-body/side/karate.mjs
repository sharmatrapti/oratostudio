// The test body doing karate: the shared action on its body and its plain drawing (WP 2.16).
import { karate } from '../../../../scripts/puppet/side/karate.mjs'
import { BODY, pose, turn, HANG, BACK, FRONT, give, rooted } from './art.mjs'

export const { frame, travel, track, body, TURN, L, LOOP, EX, OUT, N } = karate({
  body: BODY,
  art: { pose, turn, HANG, BACK, FRONT, give, rooted },
})
