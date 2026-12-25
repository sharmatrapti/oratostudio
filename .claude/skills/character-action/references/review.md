# Sending an action for review

The owner is not a programmer and decides by watching. A review is one page that plays, plus a short message that
says what to look at.

## What to send

- **Only the action in work.** Never the whole reel.
- **The clip at full speed,** on a plain light background (edges and a faint box show on light, not on dark), with
  a floor line. For a side view, small fixed marks along the floor let the owner see that a planted shoe stays by
  the same mark.
- **The hard part slowed** to a half or a third of the speed: a stop, a turn, a kick, the hair.
- **Before and after** side by side when the round fixes something they named.
- **The prop** for a seated or leaning pose.
- For a new angle, the new view beside the approved front view.

One self-contained HTML page with the clips embedded works well: a heading, a sentence saying what it is and that
it is a draft, the clips, a short list of what changed. On a snyvi desk send it with `send_document` and then
`leave_off`; otherwise give the file's full path.

## What to check before sending

1. The motion rules report nothing (`motion-rules.md`).
2. A sheet of frames across the start, the loop and the end, looked at by you: limbs the right way round, nothing
   detached, the right hand shape, the face.
3. For a cycle, every frame on one sheet, and the joint measurements per frame.
4. The loop's last frame flows into its first.

## How to word it

- Lead with where the clip is and what it shows.
- Say what changed, in body terms ("her front leg is nearly straight when the heel lands"), not in code terms.
- Say what you checked and what you could not: you looked at frames and measured joints; you cannot watch it play.
- Name the two or three things to look at.
- State anything that differs from the plan.
- End with one plain question in its own paragraph naming the next action, for example: "Does her posture look
  right now, and shall I add this walk to the app?"

## After the owner answers

Write their correction into `lessons.md` before starting the fix. Fix that thing; do not change what they did not
mention, and say so if a fix forced a change elsewhere (a straighter leg lengthened the stride).
