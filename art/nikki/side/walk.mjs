// Nikki's walk across the frame (WP 2.14): the shared action (scripts/puppet/side/walk.mjs) on her body, drawn
// with her artwork. Approved by the owner on 2026-12-25. actions.yaml names this module.
import { walkAcross } from '../../../scripts/puppet/side/walk.mjs'
import { BODY, FIT } from './body.mjs'
import { walk } from './side.mjs'
import { turn, HANG, BACK, FRONT, give, rooted } from './turn.mjs'

export const { frame, travel, track, body, INTRO, LOOP, EXIT } = walkAcross({
  body: BODY,
  fit: FIT,
  art: { walk, turn, HANG, BACK, FRONT, give, rooted },
})
