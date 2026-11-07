// A synthetic puppet for the WP 2.6 tests: a 216 px figure of flat shapes with a tinted jacket,
// an arm with a nested hand, a head with eye and mouth shapes, a nose on one side (for the
// mirror check) and a hair curl on a spring. Three actions that start and end on the home pose:
// idle (a bob and a sway), wave (the arm up, the hand swinging) and talk (the mouth stepping
// between shapes while the hand rests on the jacket, which cuts the mask).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const SIZE = 216

export const COLOURS = {
  body: '#55aa77',
  legs: '#334455',
  jacket: '#ffffff',
  skin: '#ffcc99',
  nose: '#ee8888',
  curl: '#553322',
  mouth: '#660000',
}

export const PUPPET_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">
  <!-- synthetic puppet: ground line at y=200 -->
  <g id="part:body" data-pivot="108 190">
    <rect x="84" y="160" width="16" height="40" fill="${COLOURS.legs}"/>
    <rect x="116" y="160" width="16" height="40" fill="${COLOURS.legs}"/>
    <rect x="78" y="90" width="60" height="70" fill="${COLOURS.body}"/>
    <g id="part:jacket" data-pivot="108 95" data-tint="1">
      <rect x="78" y="95" width="60" height="40" fill="${COLOURS.jacket}"/>
    </g>
    <g id="part:arm" data-pivot="138 100">
      <rect x="132" y="96" width="12" height="40" fill="${COLOURS.body}"/>
      <g id="part:hand" data-pivot="138 136">
        <circle cx="138" cy="142" r="9" fill="${COLOURS.skin}"/>
      </g>
    </g>
    <g id="part:head" data-pivot="108 90">
      <circle cx="108" cy="60" r="30" fill="${COLOURS.skin}"/>
      <circle cx="132" cy="60" r="4" fill="${COLOURS.nose}"/>
      <g id="part:curl" data-pivot="84 40">
        <circle cx="80" cy="36" r="10" fill="${COLOURS.curl}"/>
      </g>
      <g id="part:eyes" data-pivot="108 54">
        <g id="shape:eyes:open">
          <circle cx="96" cy="54" r="4" fill="#000000"/>
          <circle cx="118" cy="54" r="4" fill="#000000"/>
        </g>
        <g id="shape:eyes:closed">
          <rect x="92" y="53" width="8" height="2" fill="#000000"/>
          <rect x="114" y="53" width="8" height="2" fill="#000000"/>
        </g>
      </g>
      <g id="part:mouth" data-pivot="108 74">
        <g id="shape:mouth:smile">
          <path d="M96 72 Q108 82 120 72" fill="none" stroke="#000000" stroke-width="2"/>
        </g>
        <g id="shape:mouth:open">
          <ellipse cx="108" cy="74" rx="8" ry="6" fill="${COLOURS.mouth}"/>
        </g>
      </g>
    </g>
  </g>
</svg>
`

export const ACTIONS = {
  idle: { frames: [1, 24] as [number, number], loop: [1, 24] as [number, number] },
  wave: { frames: [101, 130] as [number, number], loop: [110, 124] as [number, number] },
  talk: { frames: [201, 240] as [number, number], loop: [206, 235] as [number, number] },
}

export const FRAME_COUNT = Object.values(ACTIONS).reduce(
  (n, a) => n + a.frames[1] - a.frames[0] + 1,
  0,
)

export function puppetActionsYaml(size = SIZE): string {
  return [
    'name: synth-puppet',
    'fps: 30',
    `size: ${size}`,
    'facing: right',
    'groundY: auto',
    'seatY: 150',
    'tint: {mask: mask, default: "#3B6EA8"}',
    'encode: {crf: 30, keyframes: 30}',
    '',
    'actions:',
    `  idle: {frames: [${ACTIONS.idle.frames}], loop: [${ACTIONS.idle.loop}], default: true}`,
    `  wave: {frames: [${ACTIONS.wave.frames}], loop: [${ACTIONS.wave.loop}]}`,
    `  talk: {frames: [${ACTIONS.talk.frames}], loop: [${ACTIONS.talk.loop}]}`,
    '',
  ].join('\n')
}

const talkMouth: string[] = []
for (let f = 206, open = true; f <= 233; f += 3, open = !open) {
  talkMouth.push(`      - {at: ${f}, part: mouth, shape: ${open ? 'open' : 'smile'}}`)
}

// The loop wraps from 235 back to 206, so the mouth is open at both, as the packer checks.
talkMouth.push('      - {at: 234, part: mouth, shape: open}')

export const PUPPET_KEYS = `springs:
  - {part: curl, gain: 1.5, stiffness: 0.3, damping: 0.7, settle: 6}
actions:
  idle:
    keys:
      - {at: 12, part: body, x: 10}
      - {at: 13, part: head, y: -6}
      - {at: 24, part: head, y: 0}
    shapes:
      - {at: 8, part: eyes, shape: closed}
      - {at: 11, part: eyes, shape: open}
  wave:
    keys:
      - {at: 110, part: arm, rotate: -150, ease: out}
      - {at: 124, part: arm, rotate: -150}
      - {at: 130, part: arm, rotate: 0, ease: in}
      - {at: 110, part: hand, rotate: 0}
      - {at: 117, part: hand, rotate: 25}
      - {at: 124, part: hand, rotate: 0}
  talk:
    keys:
      - {at: 206, part: hand, x: -30, y: -30}
      - {at: 235, part: hand, x: -30, y: -30}
      - {at: 240, part: hand, x: 0, y: 0}
    shapes:
${talkMouth.join('\n')}
`

/** Write the puppet source folder (puppet.svg, actions.yaml, actions.puppet.yaml, LICENSE). */
export function makePuppetSource(dir: string): string {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'puppet.svg'), PUPPET_SVG)
  writeFileSync(join(dir, 'actions.yaml'), puppetActionsYaml())
  writeFileSync(join(dir, 'actions.puppet.yaml'), PUPPET_KEYS)
  writeFileSync(join(dir, 'LICENSE'), 'Synthetic test puppet, generated. CC0.\n')
  return dir
}
