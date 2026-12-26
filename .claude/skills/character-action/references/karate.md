# Karate and other fast strikes

From Nikki's `karate` action (WP 2.15). **Status: approved by the owner and installed on 2026-12-26**
(the look on 2026-12-25, the app's clip the day after). The numbers below are the installed ones.

Use this page for any action with strikes, kicks or sharp stops: martial arts, boxing, a stamp, a chop.

## The action

Seen from the side, in place: 216 frames, 7.2 seconds with one pass of the combo (70 in, a 72-frame loop, 74 out).
She cannot speak in it.

| Part | Frames at 30 fps | What happens |
|---|---|---|
| Start | 20 + 2 | The turn from the viewer to the side (the walk's turn), then a moment still. |
| Bow | 28 | Down in 10, held 8, up in 10. Toward an imagined opponent, so it is seen from the side; a bow toward the camera is flat in a cut-out. |
| Into the stance | 20 | The back foot steps back; the hips drop and the fists come up. |
| Combo (the loop) | 72 | Punch, punch, front kick, settle. Repeats to fill the scene. |
| Out of the stance | 18 | The back foot steps up beside the front one; the hands open. |
| Bow, end | 28 + 4 + 24 | The same bow, a moment still, then the turn back to the viewer. |

## The stance (front stance, zenkutsu-dachi)

Nikki's numbers, in her 2160 drawing, relative to where she stood:

- The front (far) foot stays where she stood for the whole action and never moves: one contact that always holds.
- The back (near) foot is 730 px behind it, flat on the floor, the leg straight.
- **How the back foot gets there and leaves.** It is never held level in the air under a tipped shin. Carried, it
  hangs toes-down with its ankle inside a person's range. It lands on its ball with the heel about 45 degrees up,
  and the heel comes down over five frames. It leaves heel first: the heel lifts over three frames, then the foot
  comes off. The same when it leaves for the kick and comes back from it.
- The hips are 310 px behind the front foot and 135 px lower than standing, so the front shin is about upright
  with the knee over the ankle.
- Torso upright (4 to 5 degrees forward), front shoulder a little forward, both hands in fists: the front fist
  ahead at chest height, the rear fist at the hip.

## A punch

1. **The body leads.** Hips and shoulders turn first and reach their pose about two thirds of the way through;
   the arm starts a fifth of the way in and arrives last.
2. **Both arms work.** The punching fist goes from the hip straight out, level, at chest height, while the other
   fist pulls back to its hip at the same time.
3. **Fast, then a stop.** Out in 4 frames with a small overshoot, then held for 7 (the sharp stop is what makes it
   read as karate, not as reaching).
4. **Upright.** The lean stays inside the 6 degree limit; the arm does the reaching, not the back.

Nikki's combo: the rear (near) hand first, so the punching arm is in front of her body and clearly seen; then the
front (far) hand, which shows beyond her body.

## A front kick (mae-geri), with the rear leg

Four steps, and each must be seen:

| Step | Frames | What happens |
|---|---|---|
| Push off | 3 | The rear heel lifts, the foot on its ball, the hips start forward. |
| Knee up | 9 | The leg swings under her and the knee rises until the thigh is about level, the shin hanging. Meanwhile the hips travel forward until they are over the standing foot, and rise all the way out of the stance: she stands tall on a straight leg. |
| Snap out and hold | 4 + 2 | The shin swings out until the leg is nearly straight at waist height, toes pulled up. She leans back about 9 degrees as it goes out. |
| Snap back, foot down | 4 + 9 | Back to the raised knee first (skipping this makes a kick look fake), then the leg swings down and back to where the foot was; the hips sink back into the stance as it comes down, the foot lands on its ball and the heel follows. |

- **Weight:** the hips must be over the standing foot before the kicking foot leaves, or she reads as falling.
- **The standing leg is straight through the kick** (the owner, 2026-12-26: "while one leg is up in kick position
  the lower leg should be straight"). Her hips are at standing height from the raised knee to the knee coming
  back; the standing knee is about 13 degrees at the kick. It was 40 in the first approved version.
- **In the air the leg is posed by thigh angle and knee bend from the moving hip,** not by sliding the ankle in a
  straight line: the knee stays up while the shin swings.
- **The leg passes through middle poses without stopping.** Easing each piece separately made the foot flip in one
  frame on the way down; one smooth curve through the keys fixed it.
- The arms hold the guard through the kick.

## The face

The owner's request on the first draft (2026-12-25): "give her a focused face and a shout on the kick".

- **Smile** for the bows.
- **Focused** from the stance through the punches: brows down toward the nose, the upper eyelid a little lower,
  the mouth a level closed line.
- **Shout** from just before the leg snaps out until it starts back: the lips part in her profile, the inside of
  the mouth and the top teeth show, the brows stay down.

Decide the faces in the plan. Faces change in one frame, as her mouth and eye shapes do in other actions.

## What the checks need to be told

In `body(i).meant`, with the reason in a comment:

- the bows: `lean`, `head` (she bends 30 degrees on purpose);
- the kick, from the raised knee to the knee coming back: `lean` (she leans back) and `snap` (the knee may change
  up to 45 degrees a frame).

For the body model (see `motion-rules.md`), two things the owner chose to keep on 2026-12-26:

- while the back foot stands in the stance: `ankle-near` and `hip-near`. The foot is flat under a shin tipped about
  43 degrees forward and the hip is 2.6 degrees past an average one. A real stance turns the back foot out, which
  a side view cannot show;
- the eight frames going into the kick: `balance`. She drives her weight past her front foot, and the kicking leg
  and the lean back answer it.

Nothing else in the action is marked; the punches pass the ordinary limits.

## Where it is

The action is shared code, `scripts/puppet/side/karate.mjs`, and returns `frame`, `travel` (0 throughout), `track`
and `body`. Nikki's `art/nikki/side/karate.mjs` joins it to her body and artwork, and `actions.yaml` has the
`karate` line with no `travel`. The fists, the faces and the hand-posed side view (`pose`) are her artwork, in
`art/nikki/side/side.mjs`; the turns at both ends use her turn drawing from `turn.mjs` with her feet left where
they are. Its tests are in `scripts/puppet/drawn.test.ts` and `scripts/puppet/body/human.test.ts`.

## Not yet known

- No measured timings were found for a punch or a front kick; the frame counts above are judgement, and the
  owner approved how they look.
- Whether the shout should come with a sound in a video.
