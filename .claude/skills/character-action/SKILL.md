---
name: character-action
description: Give an Oratostudio character (Nikki or any later one) a new action or change an existing one - a walk, a kick, a dance step, a gesture, a sit, any body movement - from plan to installed pack. Use this whenever the owner asks for a new action or motion, says a movement looks wrong (stiff, bent, sliding, floating, "like an old person", "like a mummy"), asks to make a character do something it cannot do yet, or asks to re-pack a character. Also use it before touching art/<name>/actions.yaml, actions.puppet.yaml, art/<name>/side/ or scripts/puppet/. Not for voice or mouth movement, and not for placing an existing action in a video.
---

# Give a character an action

This is Part B of the locked process in `docs/09-character-process.md`, with everything learned while building
Nikki's 14 actions. The owner judges how motion looks; you cannot watch a clip play. So the work is arranged to put
a clip in front of the owner early and often, and to catch by measurement everything that can be measured before
they have to see it.

Read `references/lessons.md` before you start. It is short, and every line in it cost a review round.

## The steps

Stop for the owner's yes where marked. Nothing reaches `packages/assets/characters/<name>/` without their yes on a
clip.

1. **Plan** (owner's yes). A short document: what the character does, how long, seen from which side, what repeats,
   what you chose and why. An action has a start, a loop that repeats to fill time, and an end; the first and last
   frames are the standing pose so any two actions join without a jump. Decide front or side:
   a move across the picture plane (a wave, a shrug, a side kick) is keyed on the front-facing puppet; a move that
   goes forward or back (a walk, a punch, a front kick, a bow) is drawn from the side with a turn at each end,
   because toward the camera it reads flat.
2. **The real movement.** Look up how people do it, with measurements where they exist: joint angles through the
   move, which part leads, how long each phase takes. A guessed walk kept the knees bent the whole stride and
   took three review rounds to trace; measured gait fixed it in one. Say plainly when you found no numbers and
   are using judgement.
3. **Pose it.** Place the hands and feet and solve the joints from them; set the timing.
   - Front-facing: keys in `art/<name>/actions.puppet.yaml`, frame range in `actions.yaml`.
   - Side view: a module under `art/<name>/side/`. Read `references/side-view.md` first: the sign conventions and
     drawing order there are easy to get wrong.
   - A walk or anything with steps: read `references/walking.md`.
4. **Weight.** Follow-through is on for every action. Light parts (hair ends, hands, a jacket hem) lag and settle;
   heavy parts start and stop slowly. Motion that lives in one part only reads as fake: hair that moves on a rigid
   body looks like a wig, so the body has to carry the movement the hair reacts to.
5. **Motion rules.** Run the checks on every frame (`references/motion-rules.md`) and fix what they report by
   changing the poses. `--force` is for looking at a broken pose, never for a pack.
6. **Draft clip** (owner looks). Only this action. Full speed, a slowed copy of the hard part, and still frames
   (`references/review.md`). Until the look is approved, keep drafts outside the app's character files.
7. **Revise** (owner's yes on the look). Fix what they name and send again. After each round, write the
   correction into `references/lessons.md` if it is one the next action needs (see "Keep this skill growing").
8. **Into the app.** Add the action to `actions.yaml` and its tests. If the action needs something new from the
   app (the walk needed the app to move her with her steps), put it in `docs/07` first, then build and test it.
   Things that need the new action's name: `fixtures/characters/nikki-shaped/info.json` (the stand-in the contract
   tests use), any test that lists a character's actions in an expected message, and the examples in
   `packages/mcp-server/tools/character_add.md`.
9. **Pack.** `node scripts/pack-character.ts art/<name> --out <a scratch folder>/<name>`. A full pack of Nikki
   takes about 12 minutes; run it in the background. `--only a,b` makes a small pack for trying things.
10. **Final clip from the app** (owner's yes to install). Render the action through the MCP tools with the new
    pack, in both slots if it faces a way, on a light background so edges show. Ask for the action with
    `finish: true` so the clip shows its ending; as the last action without it, the loop repeats to the scene's end.
11. **Install, test, record.** Copy the pack over `packages/assets/characters/<name>/`; a new action changes
    which actions `fixtures/e2e/nikki-actions.e2e.test.ts` chains together, so read that test's failure before
    suspecting the app; run unit, browser and e2e
    tests (the three can run at once only if memory allows: this laptop has 7 GB, so one Chrome or ffmpeg job at a
    time); write sizes and timings into `docs/04` under a dated heading; update the row in `docs/08`; commit on
    the work package's branch. Do not push unless asked.

## What you can and cannot check

You can: read still frames, lay out every frame of a cycle on one sheet, measure each joint per frame, find the
frame where a foot slides or a knee snaps, compare a side view against the front view on a grid.

You cannot: see rhythm, snap, weight or charm. Say so in every review message, and name the two or three things
the owner should look at. Never write that a clip "looks right in motion".

## Keep this skill growing

The owner's rule (2026-12-25): update this skill only with what is needed to build a character or a motion, and
**ask the owner before adding anything**, so they know what the skill holds. After a review round, say what you
would add and why in one or two lines, and add it only on their yes. Keep the skill short enough to be read every
time.

Once the owner has said yes:

1. Add a line to `references/lessons.md`: the date, what the owner said in their words, what was wrong, the rule
   it became.
2. If the fault can be measured, make it a lesson check so the build finds it next time
   (`references/motion-rules.md`, "Adding one"). The aim is that the owner never has to name a fault twice.
3. When a lesson is a settled rule about bodies or movement, also work it into the page it belongs to
   (`walking.md`, `side-view.md`, `motion-rules.md`, or the body page in the character-create skill) so the next
   action starts from it.
4. When a new kind of movement is approved (fast strikes, jumps, dance), give it its own reference page and
   list it below.

## Reference pages

- `references/lessons.md` - every correction so far. Read first.
- `references/motion-rules.md` - the six rules, the numbers the checks use, the commands.
- `references/side-view.md` - how a side-view action is drawn and checked; conventions.
- `references/walking.md` - the measured walk, posture, arms, hair, the stop and the turn.
- `references/review.md` - what to send the owner and how to word it.
- `.claude/skills/character-create/references/body.md` - the character's proportions, for any new angle.
- `references/karate.md` - karate and other fast strikes: stance, punch, front kick, the faces. Approved 2026-12-26.
