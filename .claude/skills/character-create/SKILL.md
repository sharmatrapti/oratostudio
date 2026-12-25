---
name: character-create
description: Create a new Oratostudio character, or redraw part of an existing one (face, hands, hair, outfit, proportions, a new viewing angle), from brief to approved drawing with its body rules. Use this whenever the owner asks for a new character, a second character, a different look or outfit for Nikki, says a drawn part looks wrong (hands, chin, head size, hips, hair), or before editing art/<name>/puppet.svg. Not for giving a character an action (use character-action) and not for voice.
---

# Create a character

This is Part A of the locked process in `docs/09-character-process.md`, with what was learned drawing Nikki. The
character is a flat 2D cut-out drawn and posed by script: one SVG in the standing pose, cut into parts that turn
on pivots. Every action made later depends on that drawing, so mistakes here are paid for in every action: a
hand drawn out of proportion was redrawn five times after the actions that used it were already keyed.

Read `references/lessons.md` first.

Only one character exists so far. Where this skill says how Nikki was done, treat it as the working example, not
as proof the step is general. When you build the second character, note in `references/lessons.md` whatever
turned out to be Nikki-specific, and fix this skill.

## The steps

Stop for the owner's yes where marked.

1. **Brief** (owner's yes). Write who the character is before drawing anything: personality and how it shows in
   the resting face and idle; age; build and proportions; hair; outfit and colours; the part that takes the
   project's brand colour (Nikki's jacket); framing; the list of actions. It goes into `docs/07` section 9.1 and
   a decision in `docs/04`. Nothing of CreateStudio's characters is copied (D8).
2. **Look** (owner's yes). Flat 2D drawn by script is the working pipeline (D16). Offer two or three style
   candidates as stills of the standing pose (for Nikki: with and without shading and outlines) and let the
   owner pick.
3. **Standing pose.** `art/<name>/puppet.svg`, 2160 square, feet on the ground line (row 2074), front-facing and
   centred. Follow `references/drawing.md` for how parts, pivots and layers are written, and
   `references/body.md` for proportions.
4. **Alternative shapes.** Mouths (resting smile, closed, flat, a lopsided grin, three talking shapes), eyes
   (open, closed for the blink, happy, up, wink), hands (rest, open, flat, point, thumb, and a fist if an action
   will need one). Draw every hand shape from one hand model so the palm and wrist never change size between
   shapes.
5. **Colour zone.** Mark the recolourable parts with `data-tint="1"` and draw them near white in the mask sense
   (the app multiplies the colour in). Check the mask still: white on that zone only.
6. **Design review in stills** (owner's yes on the final stills). Sheets from `scripts/puppet/review.ts`: the
   standing pose, every mouth and eye shape, every hand shape close up and in a pose, the colour zone in the
   default and one other brand colour, the mirrored view. Revise and resend until approved; expect several
   rounds (Nikki took six). Put the approved stills in `docs/acceptance/<name>/`.
7. **Body rules.** In `art/<name>/actions.puppet.yaml`, before any action: `limbs`, `limits`, the `balance`
   weight map, `follow` weights, `springs` for hair. The numbers and their meaning are in
   `.claude/skills/character-action/references/motion-rules.md`. `render-puppet` prints `RULE not checked` until
   they are there.
8. **First actions.** `idle` (the home pose is its first frame; every other action starts and ends on it) and
   `talk`, through the character-action skill. Then the pack, a short scene in the app, and the owner's yes.
9. **Record.** `actions.yaml` (name, fps, size, facing, `groundY: auto`, `seatY`, `tint`, `encode`), a `LICENSE`
   in the source folder, the plan row in `docs/08`, measurements in `docs/04`. The drawing, the keys,
   `actions.yaml`, `LICENSE` and `side/` are committed; `render/` and previews are not.

## A new angle of an existing character

A side view, a back view or a three-quarter view is a new drawing of the same person. Before sending it:

- Put it beside the approved front view on a measuring grid and compare head height, shoulder, hip and ground
  lines, limb lengths and thickness (`references/body.md`).
- Check the parts that only exist from that angle: from the side, the chin, jaw, neck, the depth of the chest, the
  shape of the hip, where the hair sits relative to the body.
- Plan how the character gets from the front view to it and back (Nikki's turn morphs each shape point by point).

## What you can and cannot check

You can measure a drawing: lengths, ratios, alignment against another view, whether a mask covers only its zone.
You cannot tell whether a face is appealing or a hand looks natural. Send stills, say what you measured, and let
the owner judge the look.

## Keep this skill growing

The owner's rule (2026-12-25): update this skill only when the change is needed to build a character. A request
about one drawing is carried out and not written down; a fault that would come back on the next character or the
next angle is. For those, add the correction to `references/lessons.md` (date, their words, what was wrong, the
rule). When it is a settled rule about how a body or face is drawn, also put it into
`references/body.md` or `references/drawing.md`.

## Reference pages

- `references/lessons.md` - corrections from Nikki's design rounds. Read first.
- `references/body.md` - proportions, the face from the side, hands, hair.
- `references/drawing.md` - how `puppet.svg` and the character's files are written.
