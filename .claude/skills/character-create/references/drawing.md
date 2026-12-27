# How a character's files are written

Spec: `docs/07-technical-spec.md` section 9.1, "the 2D puppet pipeline". Nikki's files are the working example:
`art/nikki/`.

## The source folder, `art/<name>/`

| File | What it is | In git |
|---|---|---|
| `puppet.svg` | The drawing in the home pose | yes |
| `actions.puppet.yaml` | Body rules, then the keys of every action | yes |
| `actions.yaml` | Name, size, ground line, colour zone, encode settings, each action's frame range and loop | yes |
| `side/` | Modules that draw side-view actions | yes |
| `LICENSE` | The character's licence | yes |
| `render/`, `preview/` | Written by the tools; can be deleted | no |

## `puppet.svg`

- 2160 square, the home pose, feet on the ground line (row 2074, 4% above the bottom).
- Every part that moves is a `<g id="part:<name>" data-pivot="x y">`; the pivot is the joint it turns on, in SVG
  pixels. Parts nest, so a parent's turn carries its children: hand inside forearm inside upper arm.
- Alternative shapes of a part are sibling groups `id="shape:<part>:<shape>"`; one is shown per frame.
- The colour zone's parts carry `data-tint="1"`.
- Optional style layers are `<g data-style="shade">` and `<g data-style="outline">`, so a review sheet can show the
  drawing with and without them.
- Draw order is layer order.
- A far limb that must pass in front of the body for one action is a stand-in part drawn in front, off by default
  (Nikki's `arm-far-front`, used by the clap).

Nikki's parts, as a checklist for another character:
`root`, `pelvis`, `torso`, `jacket`, `head`, `eyes`, `brow-near`, `brow-far`, `mouth`, `curl-near`, `curl-far`;
per arm `arm`, `sleeve`, `forearm`, `cuff`, `hand`; per leg `leg`, `thigh`, `knee`, `shin`, `sneaker`.

Her shapes: mouth `smile`, `closed`, `flat`, `grin-side`, `talk-a`, `talk-e`, `talk-o`; eyes `open`, `closed`,
`happy`, `up`, `wink`; hands `rest`, `open`, `flat`, `point`, `thumb`, `up`; sneaker `front`, `quarter`, `side`;
pelvis `stand`, `sit`.

Name parts the same way for a new character. Actions are keyed by part name, so shared names are what would let an
action made for one character be tried on another.

## `actions.puppet.yaml`, the top of the file

```yaml
springs:   # hair that follows its parent with a damped lag
limbs:     # near-leg: {upper, lower, end, cap, hipRadius, kneeRadius, fill}
follow:    # weights: percent of body mass per part
limits:    # head: {rotate: [-25, 25]} ... degrees from the home pose
balance:   # sex, masses: [{part, segment, share, at: [x, y]}], feet, halfWidth, margin
           # segment names a part of the human body model, which gives the weight; never write a weight for a person
speech:    # the mouth shapes while speaking and at rest (voice work; D18)
actions:   # keys per action
```

## `actions.yaml`

```yaml
name: nikki
fps: 30
size: 2160
facing: right          # the side the character faces as drawn; the other slot mirrors it
groundY: auto          # the packer measures the home pose's feet
seatY: 1612            # the top of the seat under a sitting action
tint: {mask: mask, default: "#3B6EA8"}
encode: {crf: 24, keyframes: 30}
actions:
  idle: {frames: [1, 120], loop: [1, 120], default: true}
```

Each action keeps one line. Frame numbers leave gaps between actions (Nikki's start at 1, 201, 401 and so on) so
an action can grow.

## Review sheets

```
node scripts/puppet/review.ts art/<name> --out sheet.png --cols 3 \
  --cells "idle:1|home, idle:1|flat|hide=shade;outline, idle:1|tinted|tint=#3B6EA8, idle:1|mirrored|mirror"
```

A cell is `<action>:<frame>|<caption>[|mirror][|hide=a;b][|tint=#rrggbb]`.

## What the app ends up with

`packages/assets/characters/<name>/`: `info.json`, `high.webm` (2160), `mid.webm` (1080), `low.webm` (540), a
`*.mask.webm` beside each, `thumbnail.png`, `LICENSE`, `pack-report.json`. Written only by
`scripts/pack-character.ts`, and replaced only after the owner approves a clip.
