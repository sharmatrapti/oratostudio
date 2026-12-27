# The motion rules and their checks

Decision D17 (`docs/04`), spec `docs/07` section 9.1. They run in the build tools only, never at render time, and
they hold for every character, every action, both looks. A video shows characters only through packed clips, so a
rule enforced where clips are built holds in every video.

## The six rules

| Rule | Meaning | How it is declared or checked |
|---|---|---|
| **Place the end, solve the limb** | A key says where a foot or hand is; hip, knee, shoulder, elbow follow. | `limbs` in `actions.puppet.yaml`; in a side-view module the leg is solved from the ankle. A limb is never stretched past its length. |
| **Joint limits** | Each joint has a range; a knee and an elbow bend one way. | `limits: {<part>: {rotate: [least, most]}}`, degrees from the home pose. |
| **Balance** | The weight stays over what holds it: both feet, one foot during a step or a kick, the seat when sitting. | `balance` weight map (percent of body mass per part) and `feet`; an action names a `seat`. |
| **Contacts hold** | A planted foot, a resting hand, hands that meet, a seated hip do not slide. | `contacts` on the action; more than 1 px of movement is reported. |
| **Weight and follow-through** | Nothing stops dead. Light parts lag and settle; heavy parts start and stop slowly. | `follow.weights`; on for every action. Opt out with `follow: false` and a comment saying why. |
| **Gravity timing** | A fall speeds up all the way down, a landing gives and settles, a rise starts slow. | `fall`, `rise`, `land` eases on keys. |

Physics does not act: poses and timing are designed first; the rules check them and add weight and settle.

## A character's standing declarations

Before any action is keyed the character has `limbs`, `limits`, `balance` and `follow` in `actions.puppet.yaml`
(Nikki's are at the top of `art/nikki/actions.puppet.yaml`). `render-puppet` prints `RULE not checked` while one
is missing. Balance weights are not written by hand: each point in `balance.masses` names a segment of the human
body model (`head`, `trunk`, `upper-arm`, `forearm`, `hand`, `thigh`, `shin`, `foot`) and its weight is read from
`scripts/puppet/body/human.yaml` for the character's `sex`, so the front view and the side view weigh her the
same. `share` splits a segment drawn as several parts (Nikki's torso 0.76 and pelvis 0.24 of the trunk). Nikki's
`follow` weights are still written out, from a standard body-segment table: torso 38 to 50, pelvis 12, head 8,
upper arm 3, forearm 1.7, hand 0.6, thigh 10, shin 4.5, foot 1.5.

## Commands

```
node scripts/puppet/render-puppet.ts art/<name> --only <action> --check   # rules only, nothing written
node scripts/puppet/render-puppet.ts art/<name> --only <action>           # frames into art/<name>/render/
node scripts/puppet/motion.ts art/<name> --only <action>                  # strip, MP4 and motion.md in preview/
node scripts/puppet/review.ts art/<name> --out sheet.png --cells "..."    # a sheet of posed stills
node scripts/pack-character.ts art/<name> --check                         # the packer's validation alone
```

`render-puppet` stops on a broken rule and names the action and frame. The packer validates again: every action's
first and last frame is the home pose, no jump at the loop wrap, the ground line holds.

## A side-view (drawn) action

Checked on every frame by `scripts/puppet/drawn.ts` from what the module's `track(i)` reports:

| Limit | Value | Meaning |
|---|---|---|
| `slide` | 1 px | a foot that is down stays where it is |
| `sink` | 1 px | no sole below the ground line |
| `jerk` | 18 degrees a frame | a knee does not snap between frames |
| `travel` | 0.5 px | the drawing's travel agrees with `travel` in `actions.yaml` |

A deliberately fast move (a kick's snap) passes the knee limit only if the snap is spread over enough frames or
the limit gets a recorded allowance for that action. Measure it, decide with the owner's approved clip in hand,
and write the allowance and its reason into `docs/04`; do not raise the limit quietly.

## The lesson checks

Faults the owner named on review, turned into measurements (`lessonIssues` in `scripts/puppet/drawn.ts`, limits in
`LESSON_LIMITS`). The module reports its body with `body(i)`; a module without it is itself reported.

| The owner said | The check | Limit |
|---|---|---|
| "An old person's walk, too bent forward" | the torso's lean from upright | 6 degrees |
| (the same) | the head from level | 8 degrees |
| "False hair that can come down" | rooted hair moving on the head | 1 px |
| "Only the hair is moving" | hair ends moving while the body has been still | 12 frames |
| "Legs are always bent" | knee bend as a foot lands, in a walk | 12 degrees |
| (the same) | the least bend while the leg carries her | 10 degrees |
| "A mummy's walk" | shoulder turn through a stride | at least 20 px |
| (the same) | arm swing, elbow bend through a stride | at least 30, 6 degrees |

A frame that leans, tips the head or snaps a knee on purpose (a bow, a kick) says so in `body(i).meant` as `lean`,
`head` or `snap`, with the reason in a comment beside it. Use it for what the action is, never to quiet a check.

**Adding one.** When the owner names a fault that can be measured: add the limit to `LESSON_LIMITS` and the check
to `lessonIssues`, plant the fault in `scripts/puppet/drawn.test.ts`, confirm every approved action still passes
unchanged, and add the row here and to spec 07 section 9.1. A fault of taste (is the chin pretty, does the move
suit her) stays in `lessons.md` only.

On the first run the checks found two faults in the karate draft before the owner saw them: the foot flipped as it
came down after the kick, and a punch leaned past the limit.

## The body model checks (WP 2.16)

`scripts/puppet/body/human.yaml` is one human body for every character: how far each joint bends each way and how
body weight is spread, for a woman and a man, each number with its published source. The character's
`side/body.json` gives her sizes; it may narrow a joint's range and never widen one. The drawing reports her joints
on every fully side-on frame as `body(i).pose`, and `modelIssues` in `drawn.ts` checks every frame:

| Check | What stops the build |
|---|---|
| Joint range | a hip, knee, ankle, shoulder, elbow, wrist or neck more than 0.5 degrees past a person's range, either way |
| Leg reach | a foot placed more than 0.5 percent further from the hip than the leg is long |
| Balance | her weight, carried on by its own speed, comes down more than 5 percent of a leg away from the ground her feet cover |

- **Balance is judged moving.** A foot in the air counts as ground where it lands, if it lands within half a
  second. So a step or a walk passes, and standing on one leg with her weight to the side does not.
- **A foot with its heel up covers only its ball and toes.**
- **The ankle range is the unloaded one** (about 14 degrees up for a woman), so it is strict for a bent standing
  leg. A straight standing leg passes.
- **Pose with the ranges in mind, before the check:** a lifted foot hangs toes-down; a foot meets the floor on its
  ball or heel and rolls flat; elbows and knees fold one way only.
- **A deliberate exception** goes in `body(i).meant` as `balance` or the joint's name (`ankle-near`), with the
  reason in a comment. It is the owner's choice, not yours: report the finding with its frame and measurement, and
  mark it only on their yes.
- The model checks side views only. Front-view actions keep the character's own `limits` and `balance`.

## When a check fails

Fix the poses. Typical causes and cures:

- **Foot slides:** the hip moved and the foot was keyed relative to it. Plant the foot at a ground position and
  solve the leg from the moving hip.
- **Leg out of reach:** the hip lags the foot in a step. Move the hip sooner, or land the foot later.
- **Sole through the floor on a landing:** the swing path dips. Bend the knee more through the pass, or lift the
  foot by what it would sink.
- **Knee snaps:** too few frames between two poses. Add frames or ease in and out instead of only out.
- **Off balance on one leg:** bring the hip over the standing foot before the other foot leaves.
