// Nikki's karate (WP 2.15): the shared action (scripts/puppet/side/karate.mjs) on her body, drawn with her
// artwork. Approved by the owner on 2026-12-26. actions.yaml names this module.
import { karate } from '../../../scripts/puppet/side/karate.mjs'
import { BODY } from './gait.mjs'
import { pose } from './side.mjs'
import { figureAt, HANG, BACK, FRONT, give, rooted } from './turn.mjs'

export const { frame, travel, track, body, TURN, L, LOOP, EX, OUT, N } = karate({
  body: BODY,
  art: { pose, turn: figureAt, HANG, BACK, FRONT, give, rooted },
})
