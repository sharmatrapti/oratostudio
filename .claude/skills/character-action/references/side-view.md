# Drawing an action from the side

A front-facing puppet cannot show a move that goes toward or away from the camera. Such an action is drawn by a
module in `art/<name>/side/` and named in `actions.yaml` with `drawn:`:

```yaml
walk-across: {frames: [2601, 2674], loop: [2621, 2650], drawn: side/walk.mjs, travel: {intro: 345.1, loop: 1060, exit: 344.9, stop: 0.666667}}
```

**Motion is shared code; a character supplies a body file and artwork** (WP 2.16). The movement itself is in
`scripts/puppet/side/` and works on any body. The character's `side/` folder holds only her sizes, her drawings,
and one short module per action that joins the two; `actions.yaml` names that module.

## What the module exports

| Export | Meaning |
|---|---|
| `frame(i)` | Frame `i` as an SVG string, 2160 square. `null` means the puppet's home pose; the first and last frame return it so the action joins the others. |
| `travel(i)` | How far she has come at frame `i`, in source pixels. 0 throughout for an action in place. |
| `track(i)` | Per foot: `down`, `contact` (`heel` or `ball`), `x` of that contact point, `low` (lowest sole point under the ground line), `pitch`, `knee`. The motion checks read this. |

The jacket, or whatever the character's colour zone is, sits inside `<g data-tint="1">` so the mask pass finds it.

## The files

Shared, in `scripts/puppet/side/`:

- `gait.mjs`: the measured walk and its solver (see `walking.md`). `fit.mjs` fits it to one body's legs and writes
  her `fit.json`.
- `walk.mjs`: `walkAcross({ body, fit, art })`, the turn from the viewer, the stride, the turn back.
- `karate.mjs`: `karate({ body, art })` (see `karate.md`).
- A new side-view action goes here in the same form: it takes `{ body, art }` and returns `frame`, `travel`,
  `track` and `body`. Write distances for a leg of 800 units and scale them by the character's leg; angles need
  no scaling. Reuse the turn for its start and end.

The character's, in `art/<name>/side/` (Nikki's are the example):

- `body.json`: her sizes, and where her ankles and hips are when she faces the viewer. `fit.json`: her fitted walk.
- `side.mjs`: her side drawing. `walk(W)` and `pose(P)` each draw one side-on moment from the numbers an action
  hands over; `leg()`, `arm()`, `taper()`, the head with rooted hair and the faces are in it.
- `turn.mjs`: `turn(F)` draws one moment of the turn between the front view and the side view (shapes morphed
  point by point, a blink on the way), with `HANG` (her arms hanging, from the front) and her hair points.
- `walk.mjs`, `karate.mjs`: a few lines each, joining the shared action to her body and artwork.

After any change to shared code, fingerprint every frame of every character's side-view actions before and after;
an approved action must come out identical unless the owner asked for the change.

## Conventions (get these wrong and limbs bend backwards)

Coordinates are the 2160 square. She faces **screen right**. The viewer sees her **right** side, so "near" is her
right arm and leg, "far" her left.

| Thing | Value or sign |
|---|---|
| Hip centre | x 1080, y 1190 |
| Ground line | y 2074; a flat foot's ankle is at y 1990 (sole 84) |
| Thigh, shin | 410, 390 px; a leg reaches 800 and is clamped at 0.9995 of that |
| Foot contact points from the ankle | heel -46, ball +96 along the sole |
| Shoulder | x 1068 (+ shift when the shoulders turn), y 836; upper arm 226, forearm 228 |
| Rotation | SVG's: positive is clockwise on screen |
| Arm swing | positive moves the hand **back**, negative **forward**; -90 is straight ahead |
| Elbow bend | negative folds the forearm forward (the only natural way when facing right) |
| Foot pitch | positive is toe down (heel up); negative is toe up |
| Torso lean | positive leans forward; the torso, head and arms turn together about the hip |
| Knee | the leg solver always puts the knee forward (toward screen right) |

Drawing order, back to front: far arm, far leg, near leg, torso, head, near arm. So a far arm reaching forward
shows beyond the body, and a near arm always covers the torso.

Standing, both ankles are exactly a leg's length under the hip (reach 1.0). That is the home pose and is fine; any
other frame at or past reach 1.0 is a stretched leg.

## Posing a new side-view action

What worked for the walk and for the karate draft:

1. Describe the body per frame by a small set of numbers: hip offset, lean, shoulder turn, head tilt, each arm's
   swing and elbow, each foot.
2. Give a foot one of three states: **planted** at a ground position (tipped about its heel or its ball), a
   **step** along an arc between two ground positions, or **in the air** by thigh angle and knee bend from the
   moving hip. At the frame a foot leaves or lands, compute the air angles from the planted pose so there is no
   jump.
3. Interpolate between key poses with an ease per segment: ease in and out for ordinary moves, a fast ease with a
   small overshoot for a strike, a hold after it. Let the hips and shoulders reach their pose before the arm
   does: the body leads, the limb follows.
4. Drive hair ends and the jacket hem from a damped spring on the head's and hip's acceleration, clamped to a
   couple of dozen pixels. They then trail and settle by themselves.
5. Keep the head level while the torso leans: counter-tilt the head by most of the lean, except where the head is
   meant to follow (a bow).
6. Measure before rendering: worst reach, lowest sole, fastest knee change per frame. Then render a sheet of
   frames and look.

## The turn

The action starts on the front-facing home pose, turns to the side (Nikki: 20 frames in, 24 out, with a blink),
does its work, and turns back. During a turn the feet stay planted or step deliberately. The head from the side is
6% smaller than from the front; the turn blends the two so it does not jump.
