# Milestone 1 acceptance: manual run, 2026-10-31

Claude Code v2.1.316, Opus 5.5, started in the repo root with the `oratostudio` server from
`.mcp.json`. Project prepared by `node scripts/acceptance-m1.mjs`. The prompts were typed one at
a time; one extra prompt ("show 2.5 s with the guides") came between 0 and 1. The tool calls
under each prompt come from the project's `history/log.jsonl` (the edits, with their exact
arguments) and the collapsed call counts in the export (the previews).

## Result

| # | Prompt | Edit call (arguments) | Check |
|---|---|---|---|
| 0 | Open the project ... frame at 1 second | `project_open`, `render_frame` | image shown in the chat, zero issues ✓ |
| 1 | Make the title bigger | `element_edit {id: title, size: "larger"}` | one edit, no pixels, zero issues ✓ |
| 2 | Put the logo in the top right corner | `element_edit {id: logo, moveTo: "corner-tr"}` | ✓ |
| 3 | Move the subtitle under the title with a small gap | `element_edit {id: subtitle, stack: {under: title, gap: "small"}}` | ✓ |
| 4 | Make the title come in word by word from the top | `element_edit {id: title, patch: {animations: [slide-top, split by word, stagger 0.08]}}` | ✓ (stagger in seconds) |
| 5 | Start the subtitle half a second after the title | `element_edit {id: subtitle, patch: {timeline: {start: "with title +0.5"}}}` | ✓ |
| 6 | Change the background to dark navy | `project_settings {background: "bg"}` | ✓ (palette word, `#0B1021`) |
| 7 | Make the logo smaller | `element_edit {id: logo, size: "smaller"}` | ✓ |
| 8 | Use the brand colour for the title | `element_edit {id: title, patch: {color: "brand"}}` | ✓ |
| 9 | Add a lower-third with my name | `element_add {type: text, id: name, role: label, slot: lower-third, start: "with subtitle +1", in: slide-left}` | ✓ (name taken from git) |
| 10 | Make the whole video 9:16 | `project_settings {aspect: "9:16"}` | ✓ |
| 11 | Undo the last change | `history {action: "undo"}` | back to 16:9 ✓ |
| 12 | Redo it, check the layout, contact sheet, draft | `history {action: "redo"}`, `layout_report` (twice), `render_contact_sheet`, `render_video {quality: draft}` | zero issues, sheet shown in the chat, `renders/draft-0001.mp4` 480x854, 8 s, 0.9 s to render ✓ |

All ten edits are one call each with words, slots, palette names and timing words; no pixel
value appears in any argument. Every preview came back as an image in the chat. The history
holds 11 snapshots (open plus ten edits); undo and redo moved the cursor without new snapshots.

## Notes on what the model said

- **Logo "empty" before prompt 6.** The fixture logo is a brand-blue frame around a transparent
  hole, so on the brand-blue start background it is invisible. The model guessed at an
  animation (there is none) and found the cause itself after prompt 6. A fixture choice, not a
  fault; noted in docs/04.
- **Prompt 4, one word.** "Oratostudio" is one word, so the word split shows as a single slide.
  The model said so and offered letters. Correct.
- **Prompt 12, "the linter never checks the name once settled".** Not so: the linter checks each
  element's resolved (resting) box, not its animated position, so sampling at start times only
  decides which elements are visible. The name's final box is checked from 1.501 s.
- **Prompt 12, "the name is outside title-safe, unflagged".** Title-safe applies to the title role
  only (spec 5.3); the name is a label in the lower-third slot, inside the action-safe area.
- **Prompt 10 / 12, subtitle "Prompts in, video / out".** The orphaned word in 9:16 is the taste
  issue already recorded in docs/04 (WP 1.8); left for the style work.

## Export

```
❯ Open the project at fixtures/out/acceptance-m1 and show me the frame at 1 second

  Called oratostudio 2 times

● Above is the frame at 1.0 s from fixtures/out/acceptance-m1, shown at 960 px
  wide. The project itself is 1920×1080 at 30 fps, with one 8-second scene.

  - title: "Oratostudio", bold and white, in the centre.
  - subtitle: "Prompts in, video out", lower left.
  - logo: only a faint square under the subtitle at this moment. It's probably
    still animating in at 1 s, but I didn't check its timing.

  The background is the brand blue (#1F6FEB). The frame check found no problems.
  Nothing has been rendered to video yet.

  I can show the same moment with guides drawn over it, or a later time when the
  logo is fully visible.

❯ show 2.5 s with the guides

  Called oratostudio

● Above is the 2.5 s frame with the guides on. The frame check again found no
  problems.

  - title sits in the title-center slot, in the middle of the frame.
  - subtitle sits in the lower-third slot, on its left side.
  - logo has its box in the corner-bl slot, but the box is empty. At 1 s there
    was a faint square there, and at 2.5 s nothing shows at all. Possible
    causes: its animation hides it at this time, media/logo.png is blank or
    see-through, or it draws in nearly the same blue as the background. The
    frame check doesn't treat any of these as a problem, so I can't tell which
    one it is from this frame.

  Also, the subtitle's box overlaps the logo's box slightly at the top.

  I can look at the logo's timing and the image file to see why it isn't
  showing.

❯ Make the title bigger

  Called oratostudio 2 times

● The title is now one size step larger, at 120 px on the full 1920×1080 frame.
  It still fits on one line, stays centred in the title-center slot, and the
  edit reported no problems. You can see it at 2.5 s with the guides above.

  The edit was saved straight into fixtures/out/acceptance-m1/scene.json, which
  is the Milestone 1 acceptance output. You can take it back with history undo,
  or I can rerun the acceptance script if you want the fixture back to its
  scripted state.

  The logo box in the bottom-left corner is still empty.

❯ Put the logo in the top right corner

  Called oratostudio 2 times

● The logo now sits in the corner-tr slot, pushed to its top-right edge. On the
  full 1920×1080 frame it is 108 px square, at x 1716 and y 54. It no longer
  overlaps the subtitle, and the frame check found no problems.

  The box is still empty: there's no visible image in the top-right corner
  either. So the logo wasn't hidden by its old spot. The cause is the image
  itself, its animation, or its colour against the blue. I can find out which if
  you want.

  These edits are in the acceptance output's history as steps 2 (title) and 3
  (logo). History undo takes either one back.

❯ Move the subtitle under the title with a small gap.

  Called oratostudio 2 times

● The subtitle now sits centred just under the title, with a small gap of
  roughly 20 px on the full frame. Both are in the title-center slot, and the
  server moved the title up a little so the pair stays centred in it. The
  subtitle keeps its size (56 px, one line), the lower-left corner is now empty,
  and the frame check found no problems.

  This is history step 4 in the acceptance project. The logo in the top-right
  corner still shows nothing.

❯ Make the title come in word by word from the top.

  Called oratostudio 3 times

● The title now comes in from the top. At 0.05 s it sits above its place and is
  faint. By 0.2 s it has dropped into place and is still fading in. The frame
  check found no problems, and this is history step 5.

  "Oratostudio" is a single word, so splitting it word by word does nothing you
  can see: the whole title slides in as one piece. If you want the staggered
  effect, I can switch the split to letter by letter.

  The edit also replaced the title's whole animation list, and I didn't check
  what was there before. If the title had an exit animation, it's gone now;
  history undo brings it back.

❯ Start the subtitle half a second after the title

  Called oratostudio 2 times

● The subtitle now starts 0.5 s after the title. The title starts at 0, so the
  subtitle comes in at 0.5 s and stays to the end at 8 s. The timing is set
  relative to the title, so if the title moves later, the subtitle follows. At
  0.4 s only the title is on screen, which matches. The frame check found no
  problems, and this is history step 6.

  The subtitle has no entrance animation: at 0.05 s it was already fully
  visible. So it will appear all at once at 0.5 s. I can give it a fade or a
  slide if you'd like a softer entrance.

❯ Change the background to dark navy.

  Called oratostudio 2 times

● The background is now dark navy. I set it to the palette's bg colour (#0B1021)
  rather than plain CSS navy, which is a brighter blue. The frame at 2.5 s is
  above: the white title and subtitle read clearly, the frame check found no
  problems, and this is history step 7.

  That also explains the missing logo. It's a brand-blue square (#1F6FEB), so it
  disappeared on the old background, which was the same blue. On navy it shows
  up in the top-right corner. The image file was fine all along.

❯ Make the logo smaller

  Called oratostudio 2 times

● The logo is one step smaller: 81 px square, down from 108 px on the full
  frame. It keeps its right and top edges, so it stays tucked into the top-right
  corner. The frame at 2.5 s is above, the frame check found no problems, and
  this is history step 8.

❯ Use the brand colour for the title.

  Called oratostudio 2 times

● The title is now in the brand blue (#1F6FEB), which is the same blue as the
  logo. You can see it at 2.5 s above. The frame check found no problems, and
  this is history step 9.

  The colour is set as the palette word brand, not a fixed value. If the brand
  colour changes in the palette, the title follows.

❯ Add a lower-third with my name.

  Called oratostudio 2 times

● I added "Trapti Sharma" as a lower-third. I took the name from your git user
  name, so tell me if you want it written differently. It sits in the
  lower-third slot at the bottom left. It slides in from the left at 1.5 s, one
  second after the subtitle, and stays until the end. You can see it at 3 s
  above. The frame check found no problems, and this is history step 10. Its
  element id is name.

  It came out quite small: the label style gives 28 px text on the full frame. I
  can make it bigger, add a second line such as a job title, or put a
  brand-coloured bar behind it if you want a fuller lower-third.

❯ Make the whole video 9:16.

  Called oratostudio 2 times

● The video is now 9:16 portrait (1080×1920). Every element moved with its slot,
  and the layout report says "ok", which is history step 11. The frame at 3 s
  with guides is above, at half size. Looking at it, though, a few things didn't
  carry over well and the report didn't flag them:

  - The title is nearly full width. "Oratostudio" runs past the inner title-safe
    line (yellow) on both sides.
  - The subtitle wraps to two lines ("Prompts in, video / out"), with "out"
    alone on the second line. Its text also looks bigger relative to the title
    than it did in 16:9.
  - The lower-third name starts left of the title-safe line, right against the
    outer edge.
  - The logo sits above the top of the corner-tr slot, against the outer safe
    line.

  None of these break anything. They just look cramped for a portrait video, and
  the layout report missed them, which matters for the Milestone 1 checks. To
  tidy it up, I'd make the title and subtitle one size step smaller so both fit
  on one line inside the title-safe area, and nudge the name inward. Want me to
  go ahead?

❯ Undo the last change.

  Called oratostudio

● I undid the switch to 9:16. The video is back to 16:9 at 1920×1080, as it was
  after I added your name (history step 10). The navy background, blue title,
  small logo and "Trapti Sharma" lower-third are all still there.

  You can redo the portrait version with history redo. Any new edit drops it.

❯ Redo it, check the layout, show me a contact sheet and render a draft.

  Called oratostudio 5 times

● I redid the switch to 9:16, checked the layout, made a contact sheet and
  rendered a draft.

  Draft video:
  D:\workspaces\oratostudio\fixtures\out\acceptance-m1\renders\draft-0001.mp4.
  It's 480×854, 8 s, 240 frames. The render took 0.9 s (about 8.9× faster than
  real time) on the hardware encoder, with no warnings. The voice-over is in it
  but not loudness-adjusted; only a final render does that.

  Contact sheet (above, 12 frames from 0.33 s to 7.67 s): the pacing looks
  right. The title is alone at 0.33 s, the subtitle is in by 1 s, and the name
  slides in around 1.7 s and has settled by 2.3 s. From then on the frame holds
  steady with the logo top right.

  Layout check: the whole-video check found no problems, and a separate check at
  3 s also came back clean.

  That check has two gaps:
  1. It never looks at the name once it has settled. It only sampled 0.001,
     0.501 and 1.501 s, the moments elements start. The name has only just begun
     sliding in at 1.501 s, so its final place is never checked. A video where
     something only goes wrong after its entrance animation would pass. That's
     probably worth fixing before Milestone 1 closes.
  2. The name sits outside the title-safe area without being flagged. At 3 s its
     left edge is at x 86, and the title-safe margin is 108 px (10% of 1080).
     This may be intended for the lower-third slot, but docs/07 should say
     which.

  Correcting what I said earlier: the title does not cross title-safe. Its box
  runs from x 131 to x 906, inside the 108 px margins on both sides; I misread
  the overlay. The logo is also fine for a corner element.

  The one real visual problem is the subtitle: "Prompts in, video / out" breaks
  across two lines with "out" alone on the second. Making it one size step
  smaller should fit it on one line.
```
