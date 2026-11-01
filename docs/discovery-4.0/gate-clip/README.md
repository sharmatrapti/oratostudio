# Stage 2 gate clip from CreateStudio (dev-time, 2026-11-02)

How the CreateStudio alpha export for the Stage 2 gate was made, by script, so it can be repeated.
Research only: nothing here is imported by package code (D8). The export lives in
`art/createstudio/jack/` (ignored by git) with a hand-written `info.json`.

Start the app with its debug port and sign in:

    D:\apps\CreateStudio4\CreateStudio4.exe --remote-debugging-port=9223

Then, from the repo root, each step is `node docs/discovery-4.0/gate-clip/cs.mjs <step.js>`; every
step file starts with the helpers in `lib.js` pasted in front (`cat lib.js step.js > run.js`).
`1-new-project.js` needs no helpers.

1. `1-new-project.js`: clicks Start from Scratch on the dashboard (answer No to "Recover from Backup").
2. `2-square-canvas-add-jack.js`: `applyCanvasSize(1080, 1080)`, then `addSpritePreset('m564a-j8wg')` (Jack).
3. `3-actions.js`: Jack's `spriteTimeline` set to Idle 4, Wave 3, Talking 4, Pointing 4 s, scale 0.5.
4. `4-talking-full-length.js`: Talking to 8 s. `getSpriteActionMinDuration` is an action's whole
   length (intro, loop, exit) unless its start or end is disabled; Jack's Talking is 7.77 s.
5. `5-export.js`: element to the high-resolution video, Publish `setPublishFormat('video', 'webm')`
   with `transparentVideo = true`, `studioSync = false`, `outputFile` with forward slashes, `addQueue()`.
   The queued job runs by itself; the extra `cs.renderQueue.submit()` at the end of the script fails
   (it wants the job file's path) and is not needed.

Findings: the 4.0 production build hides `app._instance`; the component tree is reached from
`document.querySelector('#app')._vnode.component`. "WEBM with Transparency" is the `webm` format
plus `transparentVideo`. The 19 s 1080x1080 export took about 3 minutes and came out as VP9 with
`alpha_mode=1`, 570 frames.
