// The test body walking across the frame: the shared action on its body and its plain drawing (WP 2.16).
import { walkAcross } from '../../../../scripts/puppet/side/walk.mjs'
import { BODY, FIT, walk, turn, HANG, BACK, FRONT, give, rooted } from './art.mjs'

export const { frame, travel, track, body, INTRO, LOOP, EXIT, STOP, D1, D2 } = walkAcross({
  body: BODY,
  fit: FIT,
  art: { walk, turn, HANG, BACK, FRONT, give, rooted },
})
export const STRIDE = FIT.STRIDE
