# Walking

Nikki's `walk-across` (approved 2026-12-25) is solved from measured human gait in `scripts/puppet/side/gait.mjs`. Use
this page for any walk, run or stepping action, for any character.

## One stride, by the numbers

Phase 0 is the heel landing; one stride is both steps. A foot is on the floor for the first 60% and swings for the
rest. The other leg is half a stride behind.

| Phase of the stride | Knee bend (0 is straight) | What the leg is doing |
|---|---|---|
| 0.00 | 3 | heel lands, leg nearly straight |
| 0.07 to 0.14 | 9 to 13 | takes the weight, gives a little |
| 0.25 | 7 | straightening |
| 0.36 to 0.43 | 3 to 4 | **passes under the body, nearly straight** |
| 0.50 | 10 | heel starts to lift |
| 0.60 | 38 | pushes off, toe leaves |
| 0.72 | 60 | swings through, most bent |
| 0.81 | 45 | reaching forward |
| 0.90 to 0.96 | 15 to 4 | straightens to land |

Thigh from vertical (forward is positive): 22 at landing, 2 at 0.30, -13 at 0.48, back to 26 at 0.87.
Foot tilt (heel up is positive): -16 at landing (toes up, heel first), flat from 0.14 to 0.34, 24 at 0.50, 58 at
0.60 as it pushes off, back to -13 just before landing.

The two moments a guessed walk gets wrong are the straight leg at landing and the straight leg under the body.
Bent knees throughout read as creeping or as age.

## Nikki's settings

- Stride 1060 px in 30 frames (1 second) at her 2160 size; it was lengthened about 14% once the legs straightened,
  because straight legs reach further.
- The planted foot is exact: it does not move on the floor at all. Everything else is fitted so the knee follows
  the table (`scripts/puppet/side/fit.mjs` writes the character's `fit.json`).
- The shoe bends at the toe as the heel lifts, so the toe never dips into the floor.
- The hips rise and fall a little with each step and tilt slightly side to side.

## Posture and upper body

- Shoulders over hips, head over shoulders, chin level, chest open. A torso tipped forward with the head ahead of
  it reads as an old person's walk.
- Lean: about 2 degrees back of vertical with a 1.4 degree rock each step.
- Hips turn with the step and shoulders turn the other way (Nikki: the shoulder shifts about 26 px each way).
- Arms swing from the shoulder opposite to the legs, about 28 degrees each way; the elbow bends as the arm comes
  forward and loosens as it goes back; the hand trails the forearm.
- The head stays nearly steady, with a nod of about a degree.
- A jacket front opens and closes with the shoulder turn; the hem follows a moment late.

## Hair

Rooted. The crown, the fringe and the hair round the face move only with the head. Only the hanging ends sway, by
a few pixels, late, and more the further they are from the head, fading in gradually so no curl moves as a block.

## Starting, stopping, turning

- **Walking in:** she turns from the viewer to the side as the first step begins (20 frames), and enters part-way
  through a stride so she is in view within a few frames.
- **Stopping:** the back foot comes up beside the front one; she does not freeze mid-stride. Then she turns to
  the viewer (24 frames) with a blink.
- **Speed changes** are eased so no foot slides: the travel in `actions.yaml` (`intro`, `loop`, `exit`, `stop`)
  must match the drawing within half a pixel, and the build checks it.
- She faces the way she walks; the app mirrors her for the other direction.
- She does not speak while walking.

## Styles

- **Confident, "like a model":** a longer stride at the same rhythm, the standing leg long, the back leg trailing
  before it lifts, shoulders back, long relaxed arms, steadier head. No measurements were found for runway walks;
  it is a natural walk with that posture.
- Hip sway and one foot crossing in front of the other belong to a walk seen from the front; they do not show from
  the side.

## Sources used

- University of Missouri, Normal Gait: https://medicine.missouri.edu/sites/default/files/pm-r/Normal_Gait.pdf
- Joint angle table, PMC555760: https://pmc.ncbi.nlm.nih.gov/articles/PMC555760/table/T3
