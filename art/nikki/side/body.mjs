/* global URL */
// Nikki's sizes for her side view, read from her body file (WP 2.16).
import { readFileSync } from 'node:fs'
const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
export const BODY = read('./body.json'),
  FIT = read('./fit.json') // the walk fitted to her legs (scripts/puppet/side/fit.mjs)
export const THIGH = BODY.thigh,
  SHIN = BODY.shin,
  SOLE = BODY.foot.sole,
  GROUND = BODY.ground,
  HIP = BODY.hip[1]
