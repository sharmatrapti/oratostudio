# How a character is built and given motion

Locked by the owner on 2026-12-25. This is the path Nikki took, and every later character and action follows it.
It covers the drawing and the motion. Voice and mouth movement are not part of it (D18, spec 07 section 9.1).

**The pattern throughout:** a draft is made, the owner looks, it is revised until the owner says yes, and only then
does it go into the app. Nothing reaches `packages/assets/characters/<name>/` without the owner's approval of a clip.

When a step changes, edit it here with a date.

## Part A. Build the character (once per character)

| Step | What happens | Owner's yes |
|---|---|---|
| **A1. Brief** | Who the character is: personality, age, look, outfit, colours, the part that changes colour (Nikki's jacket), the framing, the list of actions. Written into spec 07 section 9.1 and `docs/04` (D13 for Nikki). | On the brief |
| **A2. Look** | The style is chosen. Nikki is a flat 2D cut-out drawn and animated by script (D16); the soft 3D look is kept for `nikki-3d`. | Yes |
| **A3. Standing pose** | One drawing, `art/<name>/puppet.svg`, in the resting pose with the feet on the ground line. Every part that moves is its own group with a pivot: head, torso, upper arms, forearms, hands, thighs, shins, feet, curls. | |
| **A4. Alternative shapes** | Mouth shapes, open and closed eyes, hand shapes (open, pointing, fist), one shown per frame. | |
| **A5. Colour zone** | The recolourable part is marked, so the mask pass and the app's `tint` work. | |
| **A6. Design review in stills** | Sheets from `scripts/puppet/review.ts`: the standing pose, every mouth and eye shape, the colour zone in two colours, the mirrored view. Revised and sent again until approved. Nikki took 6 rounds; her hands took more rounds later. The approved stills go in `docs/acceptance/<name>/`. | On the final stills |
| **A7. Body rules** | Before any action is keyed the character declares, in `actions.puppet.yaml`: `limbs`, `limits` (how far each joint may turn), a `balance` weight map, and `follow` weights (which parts lag and settle). `render-puppet` prints `RULE not checked` while one is missing. | For side-view actions the character also has a body file, `side/body.json` (added 2026-12-26, WP 2.16): her sizes, her sex and her height as a person. Joint ranges and body weights are not hers to declare: they come from the shared human body model, and she may only narrow a range. |

## Part B. Give the character an action (once per action)

| Step | What happens | Owner's yes |
|---|---|---|
| **B1. Plan** | A short plan sent as a document: what the character does, how long, seen from which side, what repeats. Every action has a start, a middle that loops for as long as the scene needs, and an end; its first and last frames are the standing pose, so actions join without a jump. | On the plan |
| **B2. The real movement** | For body mechanics, look up how people do it, with measurements where they exist. The walk only looked right once it was rebuilt from measured knee angles. | |
| **B3. Pose it** | Key poses and timings. A hand or foot is placed where it should be and the elbow, knee, shoulder and hip are solved from it. A front-on action is keyed in `actions.puppet.yaml`; an action seen from the side is drawn by a module under `art/<name>/side/` (`drawn:` in `actions.yaml`). | |
| **B4. Weight** | Follow-through is on for every action: light parts follow late and settle, heavy parts start and stop slowly, a fall speeds up and a landing gives. An action opts out with `follow: false` and a reason in a comment. | |
| **B5. Motion rules** | `render-puppet` checks every frame and stops on a broken rule (D17): a planted foot, a resting hand or a seat does not slide; nothing sinks into the floor; no joint passes its limit; the weight stays over the feet or the seat; no limb is stretched past its length; the ends are the standing pose. Contacts are marked as `contacts`, a seat with `seat`. Fix the keys; `--force` is only for looking at a broken pose. | |
| **B6. Draft clip** | A clip of this action only, at full speed and slowed down, with still frames (`scripts/puppet/motion.ts` for a keyed action). A seated or leaning pose is shown with its prop. Sent as a document. | |
| **B7. Revise** | The owner says what looks wrong; it is fixed and sent again. The side walk took seven rounds: chin, posture, a model's walk, hair, proportions, straight knees. | On the look |
| **B8. Into the app** | The action joins `actions.yaml`, with tests. What the action needs from the app (the walk needed the app to move the character with her steps) is specified in `docs/07` first, then built and tested. | |
| **B9. Pack** | `scripts/pack-character.ts` joins every action into the character's videos at three sizes with their masks, and validates each action again for jumps at the joins. | |
| **B10. Final clip from the app** | A clip rendered by the app, using the character by name, to confirm it matches the draft. | To install |
| **B11. Install, test, record** | The new pack replaces the old one; unit, browser and e2e tests run; sizes and timings go into `docs/04` under a dated heading; the plan entry in `docs/08` is updated; the work is committed. | |

## Rules learned on the way

- **A named fault becomes a check.** When the owner names a fault that can be measured (a lean, a bent knee, hair
  that slides), it is added to the lesson checks (spec 07 section 9.1, `LESSON_LIMITS`) with a test that plants it,
  so the build finds it next time. Faults of taste stay with the owner.
- **One action per review.** A review clip shows only the action in work.
- **Frames and numbers can be checked by the tools; motion is judged by the owner.** Still frames and joint
  measurements catch faults, but rhythm and feel are decided by watching the clip.
- **Measured data for real movement.** A guessed walk had bent knees throughout; measured gait fixed it.
- **Motion is made once, for every body (2026-12-26).** A side-view action is shared code that takes a body file
  and the character's artwork. A new character gets the existing side-view actions by supplying those two; her
  walk is fitted to her legs by a tool, not by hand. After any change to shared code, every approved action must
  draw the same frames as before, checked by fingerprint.
- **Hair is rooted.** Only the hanging ends sway, a little and late.
- **Check proportions against the front view** whenever the character is drawn from a new angle.
- **A move that goes sideways is drawn from the side,** with the turn from and to the viewer at its ends.
- **A character cannot speak in every action** (D18); a side-view action is not one she speaks in.
- **Older projects follow a new pack.** `project_open` brings a project's copy of the character's timings to the
  current pack.

## Where things live

| What | Where |
|---|---|
| Drawing, keys, action list, side-view modules | `art/<name>/`: `puppet.svg`, `actions.puppet.yaml`, `actions.yaml`, `side/` |
| Tools that pose, check, preview and review | `scripts/puppet/` |
| The packer | `scripts/pack-character.ts` |
| Installed files | `packages/assets/characters/<name>/` |
| Props | `art/props/`, `packages/assets/props/` |
| The written rules | `docs/07-technical-spec.md` section 9.1; D13, D16, D17, D18 in `docs/04` |
