/* global URL */
// Nikki's sizes for her side view, from her body file (WP 2.16). The walk itself is shared code:
// scripts/puppet/side/gait.mjs.
import { readFileSync } from 'node:fs'
export {
  rot,
  kneeGoal,
  thighGoal,
  footGoal,
  NAMES,
  STANCE,
} from '../../../scripts/puppet/side/gait.mjs'
import { gait as solve } from '../../../scripts/puppet/side/gait.mjs'
export const BODY = JSON.parse(readFileSync(new URL('./body.json', import.meta.url), 'utf8'))
export const THIGH = BODY.thigh,
  SHIN = BODY.shin,
  SOLE = BODY.foot.sole,
  HEEL = BODY.foot.heel,
  BALL = BODY.foot.ball,
  GROUND = BODY.ground,
  HIP = BODY.hip[1]
export const gait = (v, STRIDE) => solve(v, STRIDE, BODY)
