# Decisions: Oratostudio (MCP-only video pipeline)

**Status:** agreed, 2026-10-27. Follows `03-createstudio-internals-and-own-pipeline.md`. This is the decision log for development; when a decision changes, edit it here and date the change.

---

## D1. No editor. MCP only.

**Decision:** The product is an MCP server plus a renderer. There is no visual editor, now or planned. Users create and edit videos through prompts in an MCP client (Claude Code, Claude Desktop, or any MCP client).

**Why:**
- CreateStudio's editor is a GUI that mutates a JSON scene; its engine is a web page that renders that JSON. An MCP server is the same thing without the GUI.
- The vendor's moat is the editor and asset library. Ours is that Claude writes the scene. Building an editor competes on their moat with a team of one.
- An editor could be reconsidered later only as a read-only viewer, never as the primary authoring path.

## D2. "No editor" must not mean "no preview"

**Decision:** Fast preview tools are part of milestone 1, not polish. Without a scrubber the loop is render, look, prompt again, so the renderer must be fast at previews.

**Tools required from day one:**

| Tool | Returns | Purpose |
|---|---|---|
| `render_frame(t, overlay?)` | PNG as MCP image content | Claude sees the frame and fixes overlaps, cut-off text, bad contrast before the user asks |
| `render_contact_sheet` | one PNG with ~12 frames | whole video in one call |
| `render_draft` | 480p MP4, no loudness normalisation | quick watch |
| `layout_report(t)` | JSON: bounding boxes, overlaps, text overflow, out-of-safe-area | deterministic layout linter, run after every edit |
| `render_probe` | JSON: WebGL renderer string, hardware H.264 support, measured fps | the system reports which render path it is on |

The `overlay` option burns thirds, safe area, slot outlines and each element's id and box into the preview.

## D3. The server is dumb and deterministic

**Decision:** No LLM calls inside the MCP server, except specialised models for voice (TTS) and transcription (STT). Claude in the client is the brain.

- Tools validate against a schema, apply structured edits, and render.
- Edits are local patches to `scene.json`, never full regeneration.
- Undo is numbered snapshots of `scene.json` on disk; "undo the last change" works through a prompt.
- Keeps the server testable without a model in the loop.

## D4. No natural-language converter component

**Decision:** We do not build an NL-to-edit parser or an internal LLM "converter". Claude in the client is the converter. We build the controlled vocabulary that makes its conversion reliable.

**What we build instead:**
- **Words as valid values.** Size accepts `larger`, `smaller`, `xl` as well as numbers. Position accepts slot names. Timing accepts `after t1`, `with c1`, as well as seconds. Animations accept preset names.
- **Tool descriptions that teach.** Each tool description carries 2 to 3 example calls in plain English with matching arguments.
- **Error messages that correct.** Unknown value: the reply lists the nearest valid values (`slot "bottom" unknown; did you mean "lower-third"`).
- **A style resource.** MCP resource describing vocabulary, slots, presets, house conventions; the client reads it once per session.
- **Few tools, strong shapes.** Around ten tools with precise schemas. Models choose wrong tools more often than they fill wrong arguments.

**Deferred:** an optional `apply_instruction(text)` tool that calls Claude inside the server, only if a weak or non-Claude client ever needs it. Not in v1.

## D5. Layout: slots, relative ops, linter, overlay

**Decision:** Users and Claude should almost never say pixels. Pixel coordinates remain as an escape hatch.

1. **Slots instead of coordinates.** `slot: "lower-third"` rather than x/y. One slot table per aspect ratio (16:9, 9:16, 1:1), each slot a box in safe-area percentages: title-top, title-center, lower-third, caption, corner-tl/tr/bl/br, split-left/right, character-left/right, full-bleed. Slots resolve to pixels at render time, so changing aspect ratio re-lays out the video. Text shrinks and wraps to fit its slot; images use `cover` or `contain`.
2. **Relative edit operations.** Nudges in percent, align to another element, size steps, simple vertical stacking with a gap (title + subtitle need one position).
3. **Layout linter.** `layout_report(t)` as above; Claude runs it after each edit like a type checker.
4. **Guides overlay** on `render_frame`; vision is the second check after the linter.

## D6. Render host: Playwright + full Chrome, with a fallback ladder

**Decision:** Playwright driving headless Chromium, launched as the full browser so the GPU is available. A pure Node skia renderer was rejected because it loses WebGL (transitions, shader effects) and three.js.

**Launch rules (Windows):**
- `channel: 'chrome'` (new headless = full Chrome binary, GPU-capable). If the probe still reports SwiftShader, run headed with the window off-screen and minimised, which is what the vendor's hidden Electron window is.
- Flags: ANGLE on Direct3D 11, ignore GPU blocklist, disable background timer throttling and renderer backgrounding.
- Frames are driven by `timeline.seek()` in an explicit loop; never depend on `requestAnimationFrame`.

**Fallback ladder (same shape as the vendor's):**
1. Hardware WebCodecs `VideoEncoder` in the page, then `mp4-muxer` (or `webm-muxer` for alpha), chunks streamed to disk.
2. Software WebCodecs in the page.
3. Raw RGBA frames from the page over a localhost WebSocket to Node, piped to ffmpeg `h264_nvenc` (GTX 1650 Ti) or `libx264`. On this rung the browser only draws; ffmpeg does the encode. *Corrected 2026-10-29 (WP 0.5):* this was written as "about 250 MB/s, fine on localhost"; measured, Chrome's `WebSocket.send` delivers 78 to 100 MB/s, so rung 3 runs at about 0.2x real time at 1080p30. It remains the fallback of last resort; rungs 1 and 2 are 3x real time (see Measurements). If rung 3 ever matters on a real machine, the planned fix is RGBA to I420 in the page (2.7x less data, 9 ms per frame) and 128 KB message pieces.

Software WebGL (SwiftShader) is a speed cost, not a blocker: milestone 1 (text, images, audio, animations) does not need WebGL; only transitions, shader effects and 3D do.

## D7. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript, Node 22, pnpm workspace | Fabric, GSAP, three and the MCP SDK are all JS; one language end to end |
| Scene schema | zod, exported to JSON Schema | same schema validates `scene.json` and defines tool inputs |
| MCP server | `@modelcontextprotocol/sdk`, stdio transport | one config line in Claude Code / Desktop; HTTP transport later if hosted |
| Render page | Fabric.js 6 (7 since D15) + GSAP 3 + lottie-web + gl-transitions + three.js, Vite bundle, single HTML | the vendor's proven combination |
| Render host | Playwright + full Chrome | see D6 |
| Encode | WebCodecs in page + mp4-muxer; fallback raw frames to ffmpeg | see D6 |
| Audio and mux | `ffmpeg-static`, vendor's filter chain (doc 03 section 2.6) | already documented |
| Voice | edge-tts free to start; OpenAI / ElevenLabs behind the same tool | swappable |
| Captions | whisper.cpp or faster-whisper locally for word timings | feeds the 12-style caption model |
| Lip-sync | vendor's RMS amplitude method (doc 03 section 4), ported to Node | fully understood |
| Storage | project folder on disk: `scene.json`, `media/`, `renders/`, `history/` | no database, no web server, no UI |
| Characters | Blender to VP9 alpha WebM + `info.json` action map | unchanged from doc 03 section 6.2 |

**Proposed workspace layout:** `packages/scene-schema`, `packages/renderer` (browser bundle), `packages/render-host` (Playwright + ffmpeg), `packages/mcp-server`, `packages/assets` (characters, presets, fonts).

## D8. CreateStudio stays out of the product

**Decision:** No CreateStudio tool in the MCP server. CDP driving remains a dev-time script in `docs/discovery-4.0/`.

**Why:**
- A CDP path needs the app installed, signed in, with credits, on every user's machine, and breaks on app updates. Fine for us this week, unacceptable as a dependency for anyone else.
- Exported clips are ours to use in videos we make, not ours to ship as a character library. So a CDP tool could only ever serve our own demos.
- It costs nothing to skip: a generic alpha-video element in the renderer accepts a CreateStudio export, a Blender render or a stock pack identically. The server never knows where a clip came from.

**Character work runs in parallel with engine work.** The first character is Blender art work; its brief can start now, and the engine will be ready for it by milestone 2.

## D9. Build order (revised from doc 03 section 6.5)

1. **Milestone 1:** scene JSON + schema, MCP server with about 10 tools, renderer skeleton (text, image, audio, animations, transitions, generic alpha-video element), preview tools (D2), layout slots and linter (D5), render probe and fallback ladder (D6), output MP4. The tool surface is the product, so the server and renderer are built together; the Claude storyboarder is no longer a late step.
2. **Milestone 2:** 2D character support on the alpha-video element + first custom character (user's brief, started in parallel).
3. Captions from Whisper word timings with the 12-style caption model.
4. Voice (edge-tts / OpenAI); amplitude lip-sync.
5. Catalog of our own presets and scene templates (scene folder zipped, as doc 03 section 6.1).
6. Optional: 3D GLB characters, GPU particles, per-element shader effects.

## D10. Product name: Oratostudio

**Decision (2026-10-27):** The product is called **Oratostudio** (Orato, Latin "I speak", plus studio). Package scope `@oratostudio/*`, MCP server name `oratostudio`, repo name `oratostudio`. Checked free on npm; `.com`, `.ai` and `.dev` had no DNS record at the time; trademarks and social handles not checked. Package folders keep short names (`packages/scene-schema`), published names carry the scope (`@oratostudio/scene-schema`).

## D11. Repository

**Decision (2026-10-27):** Oratostudio has its own repository at `D:\workspaces\oratostudio`, remote `https://github.com/sharmatrapti/oratostudio`, default branch `main`. The earlier `D:\workspaces\createstudio` folder is a leftover copy of the docs and is not maintained.

## D12. Spec proposals accepted

**Decision (2026-10-27):** The proposals in `07-technical-spec.md` are accepted as written: the 14 Milestone 1 tools with `history` as one tool (spec 6.1); the slot tables for 16:9, 9:16 and 1:1 (spec 5.2), to be tuned by eye with the overlay once `render_frame` exists; the vocabulary (spec 3.4); `shape` limited to rect and rounded in Milestone 1; drafts at 480p and previews 960 wide; edge-tts for TTS and faster-whisper for STT first, both behind swappable interfaces.

## D13. First character: Nikki

**Decision (2026-10-27):** The first character is named **Nikki**. Her look, personality, action list and render sizes are designed together when Stage 2 opens; the art track starts from that brief. Until then docs use `nikki` as the asset id.

**Brief settled (2026-10-31),** written into spec 9.1. Jolly, happy "you go girl" host, late 20s, playful and witty; soft stylised 3D; fair skin, dark brown curly bob, big eyes; full body, 3/4 toward screen right, mirrored for the right slot; 13 actions (the required six plus walk, sit, present, clap, celebrate, shrug, think), every one starting and ending on the idle home pose; `sit` is a perched pose with nothing under her. Two consequences for the engine: the jacket is **recolourable** (a tint mask video, an optional `tint` in `info.json` and on the `character2d` element, default denim blue), added to WP 2.1, 2.2 and 2.4; and the soft shading means the VP9 CRF is measured in WP 2.4, not taken from the vendor's. The owner builds her in Blender; no commission. The repo carries `setup_scene.py`, the `actions.yaml` template and a packer validation pass so the Blender work is modelling, rigging and acting only. The engine is built against a synthetic test character and does not wait for her.

**Amended 2026-11-07 (D16):** her first delivery is a flat 2D look drawn and animated by script in the repo; the soft-3D brief above is kept for `nikki-3d`, built after the Stage 2 gate. **Approved the same day at round 6 of the design review** (`docs/acceptance/nikki/`), with two changes to the brief for the flat look from the owner's notes: the face is front-facing and centred rather than turned 3/4, and the hair is shoulder length.

## D14. Stage 0 order and dev toolchain

**Decision (2026-10-29):** The implementation plan is approved with two changes.

1. **Risk first.** Stage 0 runs WP 0.1, then WP 0.3 and 0.4, then WP 0.5, then WP 0.2. The throwaway renderer and the render host do not need the schema, and they carry the risk (headless Chrome GPU, in-page WebCodecs, the raw-frame channel). The schema is pure TypeScript with unit tests and is first needed by Stage 1, so it lands just before Stage 1 opens.
2. **Node 26 LTS for development.** Vite 7, which current Vitest pulls in, needs Node 20.19 or newer; the laptop had 20.16. Upgrading removes the need to pin Vite 6. Published runtime packages keep `engines: ">=20"`; the workspace pins 26 in `.nvmrc`. *Changed 2026-10-29:* this first said Node 22 (the version D7 named); the unpinned `winget install OpenJS.NodeJS.LTS` installed 26.13.0, the current LTS, in place of 20.16, and 26 was kept for its longer support window.

**Why:** a failed rung or a SwiftShader-only headless Chrome changes Stage 1 work; a schema detail does not. Finding the former a few days earlier is worth more than finishing the schema first.

## D15. Fabric.js 7 for the render page

**Decision (2026-10-29, WP 1.0):** the render page uses Fabric.js 7 (pinned `7.4.0`), not the 6.9.1 that D7 and the spec named. Read from the 7.0 changelog: the breaking changes are the default `originX`/`originY` moving to `center`, a text-positioning fix, the interactive canvas target-finding refactor, the right-click defaults, and Node 20 as the minimum. None touches a `StaticCanvas` render page. Every object sets `originX: 'left'` and `originY: 'top'` explicitly, so the resolver's top-left pixel boxes map one to one and the default change cannot bite later. 7.4.0 also carries the SVG-export sanitiser fix (CVE-2026-44311), and 6.x no longer receives releases.

**Why:** starting Stage 1 on the maintained major avoids a migration in WP 1.1 to 1.4, when there will be many more Fabric objects; the cost today is one explicit origin per object.

## D16. Characters in two looks, one engine; 2D first

**Decision (2026-11-07):** Oratostudio ships characters in two looks, a **flat 2D** look and a **soft 3D** look, because some videos want one and some the other. Both are pre-rendered to alpha video and play through the one `character2d` element, the one packer and the one `character_add` tool; a video picks a look by picking a catalogue name. Nothing in the engine changes. Real 3D at render time (GLB in three.js) stays optional in Stage 7.

**Order:** the 2D look first, through the Stage 2 gate; the 3D look after, as Stage 2b beside Stages 3 and 4.

**Nikki in both looks (D13 amended 2026-11-07).** Her personality, outfit, colours, 13 actions and timings stay as briefed in spec 9.1. Her first delivery is the flat look, catalogue id `nikki`; the soft-3D brief stays for `nikki-3d`. Whether `nikki-3d` is her again or a second person is decided when 2b opens.

**Why 2D by script.** The 3D brief needs modelling, rigging and acting in Blender, which is human work and the longest item left in Stage 2. A flat character does not: it is vector art plus a cut-out puppet animated by numbers, so the whole 2D track is scripts in the repo (`scripts/puppet/`, spec 9.1) that write the same PNG sequences the packer already takes, and every step is reviewable as a picture. Blender stays the tool for the 3D look; the two tracks meet at the packer and never before.

## D17. Physics rules shape character motion at build time, never at render time

**Decision (2026-12-05):** character motion, in the flat 2D look and the soft 3D look alike, follows a fixed set of physics rules: limbs are solved from where the foot or hand is placed, joints stay inside their limits, the body stays in balance, planted feet and resting hands do not slide, parts have weight and follow through, and falls and landings are timed by gravity. The rules are written out in spec 9.1 ("Motion rules") and are binding on every action that is keyed, reviewed or re-keyed from this date, with or without tool support.

**Where they run.** Only in the character build tools (the 2D puppet scripts in `scripts/puppet/`, the Blender scripts at Stage 2b), and the result is baked into the packed clip. The renderer, the render page and the MCP server play clips as before and are not touched. So **render time does not change**, and the same scene still renders the same frames (D3). A simulation (a spring, a baked Blender physics pass) is allowed while building a clip because its output is frozen into keys or frames before packing; nothing is simulated while a video renders.

**Why.** Nikki's `sit` took nine desk reviews (the ninth on 2026-12-05) because every hip, knee and ankle was placed by hand and judged by eye; knees that did not bend, a floating thigh and a pose that read as standing on one leg would each have been caught by a rule before a review. The ideas are borrowed from how physically driven characters work in games (an active ragdoll chases an animated pose through joint motors, with joint limits and per-bone weights; reference read 2026-12-05: `R3X-G1L6AME5H/Godot-Active-Ragdolls`, MIT). **No code is taken**, and no game engine or physics library is added.

**Physics polishes motion, it does not act.** Poses and timing are still designed; the rules check them and add weight and settle. A character is never handed to a free simulation.

**Order.** The rules apply to authoring now. Their tool support in the 2D puppet scripts is WP 2.12 (`docs/08`), after `sit` is signed off and before `think` and `walk`; the 3D look takes the same rules into its Blender scripts at Stage 2b.

**Proof to record under a dated heading when WP 2.12 lands:** the per-frame render cost of the Nikki gate video before and after (159 to 236 ms on 2026-11-07, must stay in range), the motion check of three actions at 480 px (about 15 s on 2026-11-10, within 5%), a full-size render of one action (within 5%), and the ten approved actions rendering identical frames before and after.

**Amended 2026-12-06 (owner's direction): the rules are common to every video, not a per-action choice.** Follow-through is on for every action of every character unless the action opts out; a character declares joint limits, a weight map and follow weights before it is keyed; the render of a character stops on a broken rule. Because a video shows characters only through packed clips, this covers every scene and render with no change to the renderer, and render time still does not move.

## D18. Voice before captions; a speaking character only uses actions it can speak in

**Decision (2026-12-24, owner):**

1. **Order.** Voice (WP 4.1) and mouth movement (WP 4.3) are built before captions (Stage 3), because the first real video has Nikki speaking. After them: a chair for `sit`, the Nikki intro video, then a side-view walk.
2. **Mouth.** Switching between `talk` and `idle` at every pause would make her body jump and would leave her unable to speak while waving or pointing. Instead each speaking action is packed twice with the same body on every frame, mouth moving and mouth still, and the renderer picks per frame from the sound (spec 9.3). The mouth follows the sound on and off, not single words.
3. **Dialogue rule.** While a character is speaking it plays only actions it can speak in: `talk`, `wave`, `point`, `present`, `shrug`. Never `idle` and no other action during its own dialogue; in a pause it stays in the speaking action with the mouth still. WP 4.3 makes `lipsync` refuse an action with no speaking version.
4. **edge-tts is for drafts.** It reaches Microsoft Edge's read-aloud service unofficially and no terms allowing publication were found; the provider is marked `draftOnly`. A published video uses a licensed provider (WP 4.2) or a recording. The script text is sent to the service.
5. **Nikki's voice is `ava`** (US English), chosen by the owner from four samples.

## Milestone 1 acceptance

- [x] `render_probe` on the dev laptop reports a real GPU renderer and hardware H.264 encode; a 10 s 1080p30 render finishes faster than real time. If a rung of the ladder fails, the probe names it and the measured time is recorded here, not assumed. *Checked 2026-10-31 through the MCP server (`fixtures/e2e/m0.e2e.test.ts`):* GTX 1650 Ti over ANGLE D3D11, WebGL hardware, hardware VideoEncoder and NVENC both available, rung 1 by default, no rung failed; 10 s of 1080p30 final in 5.67 s of tool-call wall time (1.76x real time).
- [x] Ten natural-language edits ("make the title bigger", "put the character on the right", "caption at the bottom", ...) each resolve in one tool call with no pixel numbers, and `layout_report` shows zero overlaps afterwards. *Checked 2026-10-31, scripted (`fixtures/e2e/ten-edits.e2e.test.ts`):* the ten PRD section 7 edits, one call each, none with a pixel value, `layout_report` over the whole video with zero issues of any kind after each, "undo the last change" byte-exact; the 9:16 result renders. Edit 6 uses a colour start (decided 2026-10-31: the start scene `m1-acceptance-start.json` has a colour background, so "dark navy" is one `project_settings` call).
- [x] Doc 01's M0 test video renders end to end through the MCP server. *Checked 2026-10-31:* built with tool calls only (import background, logo and voice; title, subtitle, logo, audio; scene length from the voice), final 1080p MP4 with H.264 and AAC, both streams 6.13 s, -22.7 LUFS, the video frame at 2 s equal to `render_frame` at 2 s within 0.03% of pixels.
- [x] Manual run of the ten prompts in Claude Code, transcript in `docs/acceptance/m1/transcript.md`, previews seen as images in the chat. *Checked 2026-10-31* (Claude Code 2.1.316, Opus 5.5, the server from `.mcp.json`): Claude picked one edit call per prompt from the tool descriptions alone (`element_edit` with `size: "larger"`, `moveTo`, `stack`, `patch`; `project_settings` for background and aspect; `element_add` for the name), no pixel value in any argument, no issues after any edit, undo and redo through `history`, every frame and the contact sheet shown as images in the chat, the 9:16 draft rendered in 0.9 s.

## Measurements

### 2026-10-27, dev laptop, before any code

Taken with the system ffmpeg 8.1 (gyan.dev full build) on the GTX 1650 Ti, driver 457.49 (CUDA 11.1).

| What | Command | Result |
|---|---|---|
| NVENC availability | `ffmpeg -f lavfi -i testsrc=size=1280x720:rate=30 -t 1 -c:v h264_nvenc -f null -` | **Fails**: `Cannot load cuMemAllocAsync` (a CUDA 11.2 call). The encoder is compiled in but the driver is too old to run it. Rung 3 falls back to `libx264` until the driver is updated. |
| Software H.264 speed | `ffmpeg -benchmark -f lavfi -i testsrc=size=1920x1080:rate=30 -t 10 -c:v libx264 -preset veryfast -f null -` | 10 s of 1080p30 in **3.5 s** wall-clock (about 85 fps), peak RSS 1.5 GB. Faster than real time on the CPU alone. |

Consequence: the "faster than real time" gate does not depend on the GPU. A driver update (current NVIDIA line, CUDA 12.x) is pending; NVENC, Chrome's hardware WebCodecs path and faster-whisper's GPU mode are re-measured after it.

### 2026-10-28, dev laptop, after the driver update

GeForce Game Ready 621.01 WHQL (notebook, DCH) installed; `nvidia-smi` reports driver 621.01, CUDA 13.5. Same ffmpeg 8.1, same commands at 1920x1080, 30 fps, 10 s.

| What | Command | Result |
|---|---|---|
| NVENC availability and speed | `ffmpeg -benchmark -f lavfi -i testsrc=size=1920x1080:rate=30 -t 10 -c:v h264_nvenc -preset p4 -f null -` | **Works.** 10 s of 1080p30 in **2.6 s** wall-clock (117 fps, 3.85x real time), peak RSS 0.7 GB, CPU time 6.7 s. |
| Software H.264 speed (re-run) | `ffmpeg -benchmark -f lavfi -i testsrc=size=1920x1080:rate=30 -t 10 -c:v libx264 -preset veryfast -f null -` | 10 s in **3.5 s** wall-clock (85 fps), peak RSS 1.5 GB, CPU time 30.4 s. Unchanged. |

Consequence: rung 3 uses `h264_nvenc` on this laptop; `libx264` stays the fallback for machines without NVIDIA. NVENC is only 1.35x faster than x264 at this size, but it uses a fifth of the CPU time, which matters because the browser is drawing frames on the same CPU at the same time. Chrome's hardware WebCodecs path (rung 1) and faster-whisper's GPU mode are measured when their WPs land (WP 0.4 and the captions WP).

### 2026-10-29, dev laptop, Stage 0 gate (WP 0.5)

Taken with `pnpm --filter @oratostudio/render-host probe` and `demo --rung N --seconds 10` on the throwaway page (WP 0.3: 2D canvas, GSAP rectangle, time stamp) at 1920x1080, 30 fps. Headless Chrome 156.0.8078.73 through Playwright 1.64.1 `channel: 'chrome'` with the D6 flags. ffmpeg 8.1 (gyan full build) on PATH. Driver 621.01. `fixtures/out/probe.json` holds the full probe.

| What | Result |
|---|---|
| Launch mode | `headless`. No SwiftShader; the headed-offscreen fallback was not needed. |
| WebGL renderer string | `ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Ti (0x00001F95) Direct3D11 vs_5_0 ps_5_0, D3D11)`, WebGL2. **Real GPU in headless Chrome.** |
| WebCodecs `VideoEncoder` `avc1.640034` | `isConfigSupported`: prefer-hardware **true**, prefer-software true. 30-frame test encode 418 ms (hardware) vs 398 ms (software). The API does not say which path actually ran; the near-equal times suggest the per-frame overhead, not the encoder, dominates at this size. |
| ffmpeg `h264_nvenc` real test encode | works, 661 ms for 1 s of 720p30 (includes process start). |
| Default rung chosen by the probe | 1 |
| Draw loop (60 seek+draw, no encode) | 0.9 ms total; the throwaway scene costs nothing, so these numbers measure the pipeline, not drawing. |

Render speed, 10 s of 1080p30 (300 frames), wall-clock for the frame loop including encode and mux:

| Rung | Path | Wall-clock | fps | Real-time factor | ffprobe |
|---|---|---|---|---|---|
| 1 | page `VideoEncoder` prefer-hardware, chunks over ws, `mp4-muxer` | **2.77 s** | 108 | **3.6x** | h264, 1920x1080, 30 fps, 300 frames, 10.000 s |
| 2 | same, prefer-software | 3.38 s | 89 | 3.0x | same |
| 3 | raw RGBA over ws, ffmpeg `h264_nvenc -preset p4` | 47.0 s | 6.4 | 0.21x | same |
| 3 | raw RGBA over ws, ffmpeg `libx264 -preset veryfast` | 50.0 s | 6.0 | 0.20x | same |

All four files decode fully in ffprobe (`-count_frames` = 300), so the `avcC` description forwarded with the first chunk is correct on rungs 1 and 2.

**Rung 3 is far slower than D6 assumed.** D6 said "about 250 MB/s at 1080p30, fine on localhost". Measured: the page's `WebSocket.send` tops out at **78 to 100 MB/s** on this Chrome, whether 1, 4 or 8 sockets are used and whether messages are 128 KB or 8 MB (best: one socket, 128 KB pieces, 100 MB/s). A 1080p RGBA frame is 8.3 MB, so transport alone is 83 to 106 ms per frame. The rest of the rung is cheap: `getImageData` 6 ms, draw 0.1 ms, ffmpeg keeps up (NVENC and x264 give the same total). An HTTP POST per frame was worse (21 MB/s). `VideoFrame.copyTo` with `format: 'I420'` is refused by this Chrome ("doesn't support explicit copy to non-RGB formats"). A JS RGBA to I420 conversion costs 8.8 ms per frame and would cut the payload 2.7x, giving roughly 0.6x real time; not built, because rung 3 is the fallback of the fallback and it works.

Consequence for the Stage 0 gate: **passed.** Real GPU, hardware WebCodecs config supported, 10 s of 1080p30 in 2.8 s on the default rung, and every rung produces a playable MP4. Rung 3 stays as the last fallback and the 250 MB/s figure in D6 is corrected below.

Stage 0 also produced the WP 0.1 and 0.3 proofs: fresh clone install/build/test green; the single-file render page is 77 KB; `seek(1.5)` + `capture('png')` lands the rectangle at the pixel GSAP predicts.

### 2026-10-29, dev laptop, WP 1.0 thin slice

Through the MCP server over stdio (`node packages/mcp-server/dist/index.js`, driven by the SDK client exactly as Claude Code does via `.mcp.json`): `project_open` at `fixtures/out/slice`, `element_add` of a title "Hello" in `title-center`, `render_video`. Fabric 7.4.0 `Textbox` with Inter loaded through `FontFace` from the asset server. Rung 1 on every call.

| Call | Wall-clock | Notes |
|---|---|---|
| `project_open` (create) | 10 ms | folders, `scene.json`, `project.json`, snapshot 0001 |
| `element_add` (text) | 5 ms | validate, resolve, atomic write, snapshot 0002 |
| `render_video` draft, 3 s at 854x480 | 4.05 s cold, of which the frame loop was **0.54 s (5.6x real time)** | cold = browser launch, page load, probe with its two test encodes |
| `render_video` final, 3 s at 1920x1080 | 1.31 s warm, frame loop **1.27 s (2.4x real time)** | 90 frames, 8 Mbit |
| `render_probe` | 3 ms | cached from the render; writes `renders/probe.json` |
| CLI `demo --rung 1 --seconds 2` (title + stamps) | 0.91 s for 60 frames (2.2x) | the Fabric page draws slower than the WP 0.3 rectangle: 66 fps against 108 |

The renderer bundle is 361 KB (Fabric 7 adds about 280 KB to the WP 0.3 page). Test counts after the WP: 73 unit, 6 browser, 9 e2e, all green on this laptop.

### 2026-10-29, dev laptop, WP 1.1 elements

Golden frames of `fixtures/scenes/elements.json` (image `cover` and `contain`, an alpha PNG, a rounded shape with a stroke, a title, an H.264 clip with `trim`, a VP9 alpha clip with `loop`, an audio element that is not drawn) at 960x540 and four times, stored under `fixtures/golden/`; a second run matches with pixelmatch threshold 0.1 and 0.2% of pixels allowed to differ.

Frame accuracy: the 10 s 1080p30 counter clip (`scripts/fixture-clips.mjs`, the frame number burnt in as nine bit boxes) shows counter n at frame n for all 300 frames through `<video>` with `currentTime` set to the frame plus half a frame and awaited on `seeked`; a backward jump, a jump to the last frame and a scene cut land right too. The WebCodecs `VideoDecoder` fallback the spec names for a failed counter test was therefore not built.

| What | Result |
|---|---|
| 300 seeks of the 1080p30 clip in the test loop (pixel readback included) | 17.1 s, 18 fps, 0.59x real time |
| 10 s render on rung 1 of that clip full-bleed plus a title, 1080p30 | 17.7 s, 17 fps, **0.56x real time** |
| Same rung, text-only scene (WP 1.0) | 2.4x real time |

**Video is the slow element.** Each frame costs a `<video>` seek of about 55 ms at 1080p H.264. The spec's forward-only decode cannot be expressed through `<video>`, which seeks on every `currentTime` write, so a scene with a full-frame clip renders below real time on this laptop. Open point below; the lever is the in-page WebCodecs `VideoDecoder` fed by a demuxer (spec section 7), which decodes forward without seeking.

**Fixture bug found and fixed:** `fixtures/media/logo.png` had alpha 0 on every pixel since WP 0.1 (ffmpeg `drawbox` on a transparent `color` source blends colour but never writes alpha), so the logo was invisible and nothing in Stage 0 drew it. Regenerated through a mask and `alphamerge`; the alpha test clip got the same fix.

Test counts after the WP: 73 unit, 14 browser, 9 e2e, all green. Renderer bundle 365 KB.

## 2026-10-29, dev laptop, WP 1.2 animations

Seek plus draw with animations in flight, measured in `animations.browser.test.ts` on the split-letter fixture (one title split into 17 Fabric texts, each with its own slide-top tween, 480x270): **1.39 ms per frame** over 60 frames. The compiled timelines cost nothing visible next to the 9 ms Playwright round trip per frame measured for the encode ladder above, so animation count is not a render-speed lever to watch. Golden sheets of every preset and the split goldens are in `fixtures/golden/animations-*.png`.

Two things learned while building it, both now in spec 3.3: a `-back`/`-bounce`/`-elastic` ease on opacity overshoots to full alpha mid-fade and reads as no fade, so the suffix leaves opacity alone; and Fabric's per-glyph boxes (measured at 400 px and scaled) place words a few percent too far left compared with the single `fillText` it uses for an unstyled line, so split fragments are positioned by the browser's own `measureText` instead.

## 2026-10-29, dev laptop, WP 1.3 transitions

Seek plus draw per 1920x1080 frame, each frame forced to finish with a one-pixel `getImageData` (without it the GPU work is still queued when `seek` returns and every path reads as 0.3 ms). Two scenes: a title over the brand colour, then a cover image and a title. 30 frames inside the 1 s window and 30 after it.

| WebGL | Transition | Path | In the window | After it |
|---|---|---|---|---|
| GTX 1650 Ti (ANGLE D3D11) | crosszoom | WebGL | 5.0 ms | 1.1 ms |
| GTX 1650 Ti | crossfade | WebGL | 2.4 ms | 1.2 ms |
| GTX 1650 Ti | crossfade | 2D | 2.1 ms | 1.1 ms |
| GTX 1650 Ti | fade | 2D | 2.0 ms | 1.2 ms |
| SwiftShader (Vulkan, Subzero) | crosszoom | WebGL | **358 ms** | 6.8 ms |
| SwiftShader | crossfade | 2D | 28.2 ms | 6.8 ms |
| SwiftShader | fade | 2D | 24.9 ms | 6.5 ms |

On the real GPU a transition frame costs about twice a plain frame (two scene draws plus a composite) and stays far below the 9 ms Playwright round trip, so transitions do not slow a render. On SwiftShader the 2D fallbacks keep a transition at about 4x a plain frame, while the 40-tap `crosszoom` shader costs 358 ms a frame, about 11 s for a 1 s transition at 30 fps. That is why software WebGL takes the 2D equivalent where one exists and warns on `crosszoom` rather than refusing it.

## 2026-10-30, dev laptop, WP 1.4 layout

Text measurement in the page and the resolve that uses it, from `layout.browser.test.ts`:

| Measure | Result |
|---|---|
| Table mock vs page, 69 measure specs (every fixture string, every fitter size, 16:9, 9:16, 1:1) | line counts equal on all; widest width difference 2.7% (characters outside the table) |
| `resolveWithPage` after an edit that adds or resizes text | 5 to 6 ms, one page round trip, 10 strings measured (the shrink ladder) |
| After the aspect change to 9:16 (every text re-fitted) | 13 ms, one round trip, 40 strings |
| An edit that changes no text, or a warm resolve | 0.1 ms, no round trip |

The section 11 target of 200 ms for an edit's layout check is met with a wide margin on a warm page, so the host does not pre-measure fonts at startup as 5.3 suggested; the shrink-ladder prefetch makes one round trip enough. The page bundle grew from 547 to 630 KB because the schema package now carries the 89 KB Inter table; still under the 1 MB check.

## 2026-10-30, dev laptop, WP 1.5 audio

From `audio.e2e.test.ts` (ffmpeg 8.1, ebur128):

| Measure | Result |
|---|---|
| Two overlapping tones with fades, raw mix (draft) | -28.5 LUFS integrated, LRA 1.2 LU, true peak -22.4 dBTP |
| Same mix with `loudnorm` (final) | -23.1 LUFS, LRA 1.2 LU, true peak -17.0 dBTP |
| Final MP4 after AAC 256k | -23.4 LUFS |
| Final render, 4 s at 640x360: video and audio stream durations | 4.000000 s and 4.000000 s |

Single-pass `loudnorm` lands within 0.1 LU of the target on this fixture, so the two-pass form (measure, then apply with the measured values) is not needed for M1; revisit if long voice-overs drift (revisited in WP 1.8: the M0 voice-over drifted to -22.0, so final renders now use two passes). Stems are reused on the next render (three of three).

## 2026-10-30, dev laptop, WP 1.7 previews

From `previews.browser.test.ts` (headless Chrome on the GTX 1650 Ti, in-process MCP server, the 1920x1080 ten-edits fixture plus an outro scene, wall time per tool call including resolve, lint and PNG encode), two runs:

| Measure | Target (spec 11) | Result |
|---|---|---|
| `render_frame` cold: first call, browser launch + scene load | under 5 s | 0.83 s and 1.20 s |
| `render_frame` warm, 960 wide, 10 times | under 1 s | median 31 to 32 ms, max 34 to 39 ms |
| `render_frame` warm with overlay | under 1 s | 42 to 43 ms |
| `render_frame` first after an edit (scene reload) | under 1 s | 51 to 62 ms |
| Contact sheet, 12 tiles of 320, warm | under 5 s | median 187 to 199 ms |
| Contact sheet, 48 tiles with overlay | under 5 s | 818 to 867 ms |

Over the real stdio binary (`.mcp.json`, new 1920x1080 project with one title): first `render_frame` 738 ms, warm 27 ms, with overlay 42 ms, contact sheet 173 ms; each call returned `image/png` content plus a text summary. The frame at 1920 wide equals the stage capture with zero differing pixels.

## 2026-10-31, dev laptop, WP 1.8 Milestone 1 acceptance

From `fixtures/e2e/m0.e2e.test.ts` and `ten-edits.e2e.test.ts`, in-process MCP server, wall time per tool call:

| Measure | Target | Result |
|---|---|---|
| `render_probe`, first call (page probe, test encodes, NVENC check) | none | 2.87 s, once per server process |
| M0 final, 6.13 s at 1080p30 with voice (encode / whole call) | faster than real time | 2.83 s / 3.35 s (2.17x / 1.83x) |
| 10 s 1080p30 final, M0 content (encode / whole call) | faster than real time | 5.20 s / 5.67 s (1.92x / 1.76x) |
| M0 final loudness after AAC (two-pass loudnorm) | -23 LUFS | -22.7 LUFS, LRA 2.1, true peak -7.6 dBTP |
| M0 stream durations | within one frame | video 6.133 s, audio 6.132 s |
| M0 video frame at 2 s against `render_frame` at 2 s | same picture | 0.027% of pixels differ (H.264) |
| Edit tool call, each of the ten edits | under 200 ms | 5 to 26 ms |
| `layout_report` over the whole video after an edit | none | 1 to 2 ms |

The first `render_video` of a server process runs the probe, so it costs about 2.9 s more than later renders. Seen in the 9:16 contact sheet after edit 10, not caught by the linter: the subtitle wraps to two lines with one word ("out") on the second, and the content sits in the upper half with the lower half empty. Both are taste, not layout faults, and are left for the style work.

From the manual run in Claude Code: the fixture logo (a brand-blue frame round a transparent hole) is invisible on the brand-blue start background, so the previews of edits 1 to 5 could not show where the logo sat, and the model guessed at an animation before finding the cause after edit 6. A start scene for a manual run should not hide an element in its own background; a later fixture can swap the logo or the start colour. The model also read two things wrongly that the docs could state more plainly: it took the linter's start-time sampling to miss an element's settled place (the linter checks resolved boxes, which do not animate), and expected title-safe to apply to a lower-third label (it applies to the title role only, spec 5.3).

## 2026-10-31, dev laptop, WP 2.2 characters

From `packages/render-host/test/character.browser.test.ts` (headless Chrome on the GTX 1650 Ti, the synthetic 540-square character twice in `fixtures/scenes/character.json` at 960x540, 30 sequential seeks one frame apart through `renderer.seek`, wall time per seek including the Playwright round trip of about 9 ms):

| Scene | ms per frame |
|---|---|
| Two characters, one with a tint mask (three `<video>` seeks per frame) | 33.9 |
| The same with the mask removed (two seeks per frame) | 33.8 |

The mask's second decode is free at this size because every character's seeks run in parallel and `<video>` seek latency, not decode work, is the cost (same picture as the 55 ms per 1080p H.264 frame measured in WP 1.1). Option (b) of spec 9.1, packing the mask side by side with the beauty frame, is therefore not needed on this evidence; WP 2.4 re-measures with Nikki's 2160-square files, where decode work is 16 times larger. Frame identity was exact at every boundary tried (the bit boxes read 120, 135, 150, 164, 135, 136 where the timeline says so), so the `<video>` path stays for characters as for videos, and the `VideoDecoder` lever (open point below) remains the speed lever, not a correctness one.

## 2026-10-31, dev laptop, WP 2.4 character packing

From `node scripts/measure-character.ts` (the synthetic character at 2160 px with soft gradient shading, 108 frames, packed by `scripts/pack-character.ts`; results in `fixtures/out/measure-character/measure.json`). The render was cut off by a session end on the first run and repeated with `--render-only`; the two runs agree within 1 ms.

**CRF sweep** (high only, keyframe every 30 frames; SSIM and PSNR of the decoded video against the source PNGs):

| CRF | high.webm MB/min | mask MB/min | SSIM | PSNR dB | encode s |
|---|---|---|---|---|---|
| 16 | 1.3 | 0.3 | 0.99975 | 48.23 | 12.1 |
| 20 | 1.1 | 0.3 | 0.99973 | 48.22 | 10.4 |
| 24 | 1.0 | 0.3 | 0.99971 | 48.21 | 10.8 |
| 28 | 0.8 | 0.3 | 0.99968 | 48.20 | 10.5 |
| 32 | 0.7 | 0.3 | 0.99962 | 48.18 | 9.4 |

These sizes say nothing about Nikki: the synthetic character holds still between its few pose changes, so VP9 spends almost nothing on it, and SSIM barely moves across the range. **CRF 24 stays the default** (the template's `encode.crf`); the real choice is made on Nikki's packed `idle` and `talk` (art track), comparing CRF 20, 24 and 28 by eye on the jacket and face gradients with the packer's MB per minute beside them. Not decided by this measurement.

**Render cost at 1920x1080** (the character in `character-left`, 60 consecutive frames through `renderer.seek`, ms per frame including the Playwright round trip of about 9 ms):

| Character file | Mask | Keyframe interval | ms per frame |
|---|---|---|---|
| high, 2160 px | yes | 30 frames | 246.8 |
| high, 2160 px | no | 30 frames | 134.7 |
| high, 2160 px | yes | 150 frames | 394.4 (high.webm 0.5 MB/min against 1.0) |
| mid, 1080 px | yes | 30 frames | 64.6 |
| mid, 1080 px | no | 30 frames | 35.4 |

Decisions:
- **Decode at the output size.** At 2160 the decode, not the seek round trip, is the cost: four times the pixels cost four times the time, and a full-size character renders at 4 fps. The character slot is about 700 px tall in a 1080p frame, so the 1080 px `mid` file carries all the detail a 1080p render can show. The renderer will pick the smallest of `high`, `mid`, `low` that is at least the drawn size (crops scaled from `info.json`'s source pixels to the chosen file): added to WP 2.5, where Nikki's 2160 px files arrive. Until then a character renders from whatever `src` names, and the catalogue points at `high`.
- **The mask stays a separate file (option a).** It costs one extra decode of the same size: 29 ms per frame at 1080, 112 ms at 2160. Packing it side by side (option b) decodes the same pixels in one wider frame and saves only the second seek; it is not built, because decoding at the output size saves four times more and applies to the mask as well. Revisit if a mid-size render with the mask is still too slow once the size choice is in.
- **Keyframe every 30 frames (1 s)** stays the default: a 5 s interval halves the file but makes each seek 60% slower, because `<video>` decodes from the last keyframe on every seek (WP 1.1). The size is cheap; render time is not.
- WP 2.2's finding that the mask was free stands for its 540 px fixture, where decode is small next to the round trip; it does not carry to full-size characters.

## 2026-11-01, dev laptop, WP 2.5 character file by output size

`node scripts/measure-character.ts --render-only`, same synthetic 2160 px character, scene and method as the WP 2.4 table above, now with a case whose asset lists both sizes as `variants` so the resolver picks:

| Character file at a 1920x1080 render, with the mask | ms per frame |
|---|---|
| high (2160 px) named directly | 250.7 |
| mid (1080 px) named directly | 65.0 |
| chosen by the resolver from `variants` (picks mid for the 672 px slot) | 67.7 |

The automatic choice costs what the 1080 px file costs, 3.7 times less than decoding the full file. Without the mask, mid is 37.4 ms. The WP 2.4 rows reran within 4 ms. The Stage 2 gate repeats this with Nikki's own files.

## Open points

As of 2026-10-29 evening: Stage 0 is complete and its gate passed (the numbers above). WP 1.0 is done the same day: the MCP server answers over stdio with `project_open`, `element_add`, `render_video` and `render_probe`, the render page draws Fabric 7 text with the bundled Inter, and the slice proof (open, add "Hello", render a draft) runs as an e2e test and over the real stdio binary. WP 1.1 followed the same evening: image, shape, video and audio elements, golden frames, and the frame-accuracy proof for video. WP 1.2 the same night: the 23 animation presets compiled to GSAP with split text, proven by golden sheets. WP 1.3 next: scene transitions on WebGL with 2D fallbacks, proven by goldens and a SwiftShader session. WP 1.4 on 2026-10-30: text measured by the page, layout ops, the linter and the guides overlay; the ten edits leave zero issues. WP 1.5 the same day: the audio graph (stems, mix, R128 loudness on final) and the mux. WP 1.6 the same day: all 14 M1 tools and 8 resources, with contract tests for every description example and crash recovery. WP 1.7 the same day: previews drawn from the warm full-size stage, warm frame about 30 ms and a 12-tile sheet about 0.2 s. WP 1.8 on 2026-10-31: the Milestone 1 acceptance list is checked by script (M0 through the server, the ten edits, the 10 s render), with final loudness moved to two passes, and the same prompts typed into Claude Code the same day (`docs/acceptance/m1/transcript.md`): Milestone 1 is accepted. Stage 2 opened the same day with Nikki's brief (D13); WP 2.1 (schema, `info.json` loader, sprite timeline) and WP 2.2 (the renderer element, proven on a synthetic character with goldens, a seam check at the loop wrap, tint, ground line and mirror), WP 2.3 (`character_add`, `assets://characters`, character folders through `media_import`) and WP 2.4 (the Blender scripts, the packer with its validation pass, the packing measurements above) landed on 2026-10-31. Next: WP 2.5, Nikki integrated, with the renderer choosing the character file by output size. WP 2.5 to 2.9 followed (2026-11-01 to 2026-11-07): the character file by output size, the CreateStudio gate clip, D16 (two looks, one engine), the 2D puppet pipeline, Nikki drawn and approved in six rounds, her idle, talk, wave and point, and the Stage 2 gate passed on 2026-11-07 (the numbers below). Open from the gate: the `VideoDecoder` path for characters (proposed as WP 2.11).

**Decided 2026-10-29: video render speed.** A full-frame 1080p clip renders at 0.56x real time because `<video>` seeks on every frame (measured above). Frame accuracy is fine, so WP 1.1 closed without the `VideoDecoder` path. Decision: build the in-page WebCodecs `VideoDecoder` element behind the same element interface in WP 2.x alongside the character element, which needs forward decode most; until then video-heavy scenes render below real time and that is accepted. Not open.

The gate question (do rungs 1 and 2 really differ, given their near-equal times?) was settled the same evening by `nvidia-smi` encoder utilisation sampled every 0.5 s during a 20 s 1080p30 render of each rung:

| Rung | Wall-clock for 20 s | NVENC utilisation during the frame loop | GPU utilisation |
|---|---|---|---|
| 1, `prefer-hardware` | 5.44 s (3.7x) | **21 to 27% sustained** | 22 to 29% |
| 2, `prefer-software` | 7.18 s (2.8x) | **0%** (one 6 to 7% blip from the probe's own test encode, present on both) | 13 to 34% (software encode + raster) |

Chrome honours `prefer-hardware`: rung 1 encodes on the GTX 1650 Ti, rung 2 on the CPU. The times are close because the encoder is idle most of the time; the loop spends about 9 ms per frame in the Playwright `evaluate` round trip and `VideoFrame` creation, so the pipeline, not the encoder, sets the speed. Consequence: the probe's `defaultRung: 1` and its hardware label are correct. If Stage 1 ever needs rung 1 faster, the lever is batching several frames per `evaluate` call, not the encoder. Not open.

## 2026-11-07, dev laptop, WP 2.6 puppet rasterising

`scripts/puppet/render-puppet.ts` on the synthetic 216 px puppet (`scripts/puppet/fixture-puppet.ts`) scaled up with `--size`, the 30-frame `wave` in both layers, wall time per PNG written (pose, `@resvg/resvg-js` rasterise, PNG encode, write), single thread:

| Render width | ms per file |
|---|---|
| 540 | 13.7 |
| 1080 | 56.5 |
| 2160 | 307.4 |

At 2160 the cost is PNG encoding of a 2160 square, not the vector work (the drawing has a dozen shapes). The template's 1110 frames in two layers are about 2220 files, so a full 13-action character renders in about 12 minutes at 2160; Nikki's own drawing, with many more paths, is measured when she is packed (WP 2.8). The first run of the renderer took 170 ms per file at 108 px because resvg scanned the system fonts on every call; `loadSystemFonts: false` removed it (the puppet draws no text).

## 2026-11-07, dev laptop, WP 2.8 Nikki packed (idle and talk)

`node scripts/pack-character.ts art/nikki --out packages/assets/characters/nikki --only idle,talk`, her flat drawing rendered by `render-puppet.ts` at 2160 (228 frames, 7.6 s, two layers), VP9 CRF 24, keyframe every 30 frames, validation pass silent, `groundY` measured 2073:

| File | MB | MB per minute | Encode s |
|---|---|---|---|
| high.webm (2160) | 1.81 | 14.3 | 41.9 |
| mid.webm (1080) | 0.84 | 6.7 | 15.6 |
| low.webm (540) | 0.37 | 2.9 | 7.8 |
| high.mask.webm | 0.44 | 3.5 | 23.4 |
| mid.mask.webm | 0.18 | 1.4 | 8.4 |
| low.mask.webm | 0.10 | 0.8 | 3.9 |

**CRF by eye** (the open point from WP 2.4): `mid` packed at CRF 20, 24 and 28 is 7.6, 6.7 and 5.4 MB per minute, and the same talk frame from each, cropped to the face and the jacket next to the source PNG, shows no difference I can see at the review scale: flat colour with no gradients is the easy case for VP9. **CRF 24 stays** the default. The soft-3D look of `nikki-3d` will need this measured again, as WP 2.4 said. The vendor's `high.webm` is 247 MB for 113 s (131 MB per minute); Nikki's flat look is nine times smaller per minute at the same size.

**Scene proof at 1080p** (`fixtures/e2e/nikki.e2e.test.ts`, results in `fixtures/out/nikki/measure.json`): Nikki in `character-left` of a 1920x1080 scene, idle for two loops then talk, the resolver picking `mid.webm` and its mask, the jacket in the project's brand colour. Mean absolute RGB change over her box between consecutive frames:

| Where | Change per frame |
|---|---|
| Inside the idle loop (median of 8 pairs) | 0.077 |
| Across the idle loop wrap (frame 120 back to 1) | 0.062 |
| Across the cut from idle to talk (both on the home pose) | 0.062 |
| Inside the talk loop (median of 8 pairs) | 0.244 |
| Across the talk loop wrap (frame 299 back to 210) | 0.057 |

Every boundary changes less than an ordinary frame step: no seam. 60 consecutive seeks at 1080p through `mid.webm` with its mask cost **156 ms per frame** including the Playwright round trip, against 67.7 ms for the synthetic 2160 px character by the same automatic choice (2026-11-01): her frames carry far more edges than the synthetic one's flat blocks, and the mask decode is no longer free. The Stage 2 gate (WP 2.9) repeats this measurement with her four actions and is where the `VideoDecoder` lever (open since WP 1.1) is weighed. A 14 s draft (854x480, 420 frames) rendered through rung 1.

## 2026-11-07, dev laptop, WP 2.9 Stage 2 gate (wave, point, the gate list)

`wave` and `point` keyed in `art/nikki/actions.puppet.yaml` (the near hand gained `point` and `open` shapes in `puppet.svg`), rendered at 2160 in both layers (135 frames in 29 s), then `node scripts/pack-character.ts art/nikki --out packages/assets/characters/nikki --only idle,talk,wave,point`: 363 frames, 12.1 s. The first pack warned that `point`'s loop wrapped with a 0.26% change against 0.25% allowed, because the brow pop and the lean of the head ended inside the loop; both now end in the intro and the validation pass is silent. The wave was re-keyed the same evening on review (the elbow had folded outward; now the upper arm is out to the side and the forearm swings around vertical), rendered and packed again; the hands were redrawn after that on a second review (the point read as a middle finger, the open hand's thumb sat on the wrong side; the talk beats took the open hand) and packed a third time; the numbers below are from that pack.

| File | MB | MB per minute | Encode s |
|---|---|---|---|
| high.webm (2160) | 3.16 | 15.7 | 62.1 |
| mid.webm (1080) | 1.50 | 7.4 | 21.4 |
| low.webm (540) | 0.67 | 3.3 | 12.2 |
| high.mask.webm | 0.73 | 3.6 | 40.6 |
| mid.mask.webm | 0.32 | 1.6 | 12.7 |
| low.mask.webm | 0.17 | 0.8 | 6.2 |

The packed folder is 6.6 MB and is committed with this work package, as decided on 2026-11-01.

**The Stage 2 gate** (`docs/05`), checked by `fixtures/e2e/nikki-gate.e2e.test.ts`, results in `fixtures/out/nikki-gate/measure.json`:

1. **The 15 s video.** A title in `title-top`, Nikki in `character-left` with `idle` 4 s, `wave` 3.2 s, `talk` 3.6 s and `point` to the end, 1920x1080; the sprite timeline lands them at 0, 4, 7.2 and 10.8 s (one, two, one and three loop passes, the last cut at the end). Mean absolute RGB change over her box between consecutive frames:

| Where | Change per frame |
|---|---|
| Inside the idle, wave, talk and point loops (median of 8 to 10 pairs) | 0.077, 0.694, 0.582, 0.059 |
| Across the cut from idle to wave (4 s) | 0.066 |
| Across the wave loop wrap (frame 1048 back to 1013) | 0.377 |
| Across the cut from wave to talk (7.2 s) | 0.056 |
| Across the cut from talk to point (10.8 s) | 0.002 |
| Across the point loop wrap, both passes | 0.036 |

Every boundary changes less than an ordinary step inside the loop it sits in: no seam. The 15 s draft (854x480, 450 frames) rendered through rung 1. **Passed.**

2. **"Put her on the right and make her point at the title."** Through the MCP server on a project holding only the title: `character_add {asset: "nikki", slot: "character-left", actions: [...]}` from the catalogue, then one `element_edit {id, moveTo: "character-right", patch: {actions: [{name: "point"}]}}`, 6 to 9 ms over three runs. She comes out mirrored (she faces right, so the right slot flips her) and points up and inward at the title; `layout_report` finds no issue. Two calls, the edit itself one. **Passed.**

3. **The CreateStudio export.** The same scene with Jack's folder (`art/createstudio/jack`, D8: never shipped) dropped into `media/jack/` in place of hers: the same four actions through the same element land at 0, 4, 7 and 15 s and a draft renders. His version runs 19 s because his talk is 8 s (CreateStudio exports it no shorter) and the timeline snaps each action to whole loops. His hand-written `info.json` has no `facing`, so in the left slot he points away from the title; one `facing: "left"` line would fix that, the element needs nothing. **Passed.**

4. **`mid` at 1080p.** 60 consecutive seeks through `mid.webm` with its mask cost **158.9 ms per frame** on the first run, 185.8 on the second and 235.5 on the third, the same evening with other work on the laptop (the spread says the number is noisy, the floor is what counts), including the Playwright round trip (156 ms in WP 2.8 with two actions: the file's length does not matter, its edges do). That is 0.2x real time for any scene with a character at 1080p, against 0.56x for a plain full-frame video (2026-10-29) and the 9 ms per frame the loop itself costs. The `VideoDecoder` lever, open since WP 1.1 and promised for "WP 2.x alongside the character element", is now the one thing between a character scene and real-time rendering: a forward decode through WebCodecs hands the next frame without a seek, and the character element plays its video forward inside each loop pass by construction. **Proposed, not decided:** WP 2.11, a `VideoDecoder` path behind the same element interface for `character2d` (and the plain video element with it), measured against these 159 to 236 ms; it can run beside WP 2.10 and Stage 3.

## 2026-11-09, dev laptop, WP 2.10 batch 1 (listen, present, thumbs-up)

`listen`, `present` and `thumbs-up` keyed in `art/nikki/actions.puppet.yaml` on 2026-11-07 (`puppet.svg` gained `rest` and `open` shapes for the far hand and a `thumb` shape for the near hand), reviewed on the desk 2026-11-09: the thumbs-up was redrawn twice the same day (the first thumb was as thick as a fist no wider than the forearm and leaned at 45 degrees; the second, a boxy fist with the thumb at its corner, still vanished into the arm; the third is a fist 150 by 128 with a clear wrist step, a thumb 44 wide standing 70 out of the far corner, three finger rolls, the forearm folded to vertical with the elbow out at -36 so the hand clears the hair). Rendered by `render-puppet.ts --only listen,present,thumbs-up` at 2160 in both layers: 258 frames, 516 files, 54.3 s. Then `node scripts/pack-character.ts art/nikki --out packages/assets/characters/nikki --only idle,talk,listen,point,present,wave,thumbs-up`: 621 frames, 20.7 s, the validation pass silent on the first pack (no loop-wrap or home-pose warning on any of the three).

| File | MB | MB per minute | Encode s |
|---|---|---|---|
| high.webm (2160) | 5.22 | 15.1 | 99.9 |
| mid.webm (1080) | 2.50 | 7.3 | 40.8 |
| low.webm (540) | 1.14 | 3.3 | 21.5 |
| high.mask.webm | 1.19 | 3.4 | 63.9 |
| mid.mask.webm | 0.52 | 1.5 | 20.7 |
| low.mask.webm | 0.27 | 0.8 | 10.3 |

The six files are 10.8 MB for 20.7 s, the same 31 MB per minute as the four-action pack (6.6 MB for 12.1 s). The folder is committed with this batch, as decided in WP 2.9.

**Each action in a short scene** (`fixtures/e2e/nikki-actions.e2e.test.ts`, results in `fixtures/out/nikki-actions/measure.json`): every packed action but idle in a 1080p scene, idle one loop then the action for two loops; mean absolute RGB change over her box.

| Action | Frames intro+loop+exit | Usual change inside idle | Inside its loop | Across the cut from idle | Across its loop wrap | Mid-loop frame against idle |
|---|---|---|---|---|---|---|
| `talk` | 9+90+9 | 0.077 | 0.285 | 0.062 | 0.060 | 3.70 |
| `listen` | 12+90+12 | 0.077 | 0.151 | 0.060 | 0.043 | 2.50 |
| `point` | 15+45+15 | 0.077 | 0.065 | 0.064 | 0.077 | 5.55 |
| `present` | 15+45+15 | 0.077 | 0.427 | 0.065 | 0.068 | 7.47 |
| `wave` | 12+36+12 | 0.077 | 0.689 | 0.067 | 0.371 | 5.67 |
| `thumbs-up` | 12+45+12 | 0.077 | 0.140 | 0.067 | 0.066 | 5.27 |

Every cut and wrap sits at or under the idle step, the wave's wrap under its own step; every action differs from idle by at least 30 times the idle step (listen the least, moving only the head). The three new actions chained (idle 4 s, listen 6.8 s, present 4 s, thumbs-up 3.8 s) rendered as a 558-frame draft at 480p (`fixtures/out/nikki-actions/nikki-actions-draft.mp4`). The seven tests ran in 60 s.


## 2026-11-10, dev laptop, WP 2.10 motion check (scripts/puppet/motion.ts)

Reviewing the batch 1 draft MP4 showed why a renderer draft is a poor place to judge a hand: at 480p in `character-left` on the scene's dark background Nikki stands about 250 px tall, her shoes on the bottom edge. `scripts/puppet/motion.ts` looks at an action straight from `puppet.svg` and the keys instead, no pack and no Chrome: a strip of stamped frames per action (loop frames on a blue band), a clip of the intro, the loop twice and the exit, the chosen actions chained, and `motion.md` with the numbers. `--only listen,present,thumbs-up` at 480 px, tinted, in both layers:

| Action | Frames | Usual loop step | Loop wrap | Motion from frame 1 | Seconds |
|---|---|---|---|---|---|
| listen | 114 | 0.073 | 0.008 | 3.33 | 6.0 |
| present | 75 | 0.091 | 0.009 | 6.84 | 4.1 |
| thumbs-up | 69 | 0.023 | 0.007 | 4.70 | 3.9 |

14.7 s for the three (about 57 ms per frame in two layers at 480 px, with the tint multiplied in and the PNG written), against 60 s for the e2e proof through the packed files and Chrome. The wrap numbers agree with the packer's silent validation pass and the e2e test's seam check: every wrap is under an ordinary frame step. The strip is also where the thumbs-up intro was seen to swing the thumb hand through a hang-loose silhouette around frame 1207; a note for the keys, not yet changed.

## 2026-11-14, dev laptop, WP 2.10 hands redrawn and the seven actions re-packed

The hands were redrawn over five rounds of desk review (2026-11-13 and 14), with no change to the keys. The faults reviewed: the far hand was shaded on its palm but not its fingers, so it read half dark and half light; each shape had been drawn on its own (the rest palm 100 px, the thumbs-up fist 150 px, against a 96 px forearm); the forearm was a straight tube ending in a blob with no wrist; the fingers were uniform 26 px strokes fanned from an ellipse, which read as a claw. Now every hand shape is drawn on one hand model in its own frame (the wrist pivot at the origin, +y along the forearm), placed by one transform, and built from overlapping pieces in a single skin colour with light crease lines. The proportions, in the model's units at scale 1.06: palm 96 from the wrist to the knuckles and 116 wide; a finger a quarter of the palm's width; the middle finger 0.9 of the palm's length; the closed fist about as long as it is wide; the thumbs-up thumb standing out of the fist by 0.6 of the fist's length; the pointing index coming out of the fist's end (not its side) with the three curled fingers as one creased band. Both forearms taper from the elbow (r 48) to the wrist (r 37). Both hands and both forearms' skin are the same colour, with no shade (the review read a darker far hand as a fault).

**Render.** At 2160 in both layers, one run of all seven actions segfaulted in the native rasteriser after about 290 of the 621 frames (exit 139, nothing written to the log); batch 1's 258 frames had rendered in one run. Rendered one action per run instead, every run clean: 621 frames in each layer.

**Pack.** `node scripts/pack-character.ts art/nikki --out packages/assets/characters/nikki --only idle,talk,listen,point,present,wave,thumbs-up`, 621 frames, 20.7 s, 7 min 34 s; no errors or warnings, every action's start and end match home exactly, the largest loop seam 2.1e-5:

| File | MB | MB per minute | Encode s |
|---|---|---|---|
| high.webm (2160) | 5.56 | 16.1 | 108.6 |
| mid.webm (1080) | 2.65 | 7.7 | 50.5 |
| low.webm (540) | 1.20 | 3.5 | 44.5 |
| high.mask.webm | 1.19 | 3.4 | 100.4 |
| mid.mask.webm | 0.52 | 1.5 | 38.5 |
| low.mask.webm | 0.27 | 0.8 | 20.4 |

11.4 MB for the six files against 10.8 MB before: the creases and finger detail cost 3 to 6 percent on the beauty files, and the masks are unchanged.

**Proofs re-run.** `fixtures/e2e/nikki-actions.e2e.test.ts` and `fixtures/e2e/nikki-gate.e2e.test.ts`, 14 tests passed in 400 s. Each action in a short 1080p scene, mean absolute RGB change over her box:

| Action | Usual change inside idle | Inside its loop | Across the cut from idle | Across its loop wrap | Mid-loop frame against idle |
|---|---|---|---|---|---|
| `talk` | 0.081 | 0.330 | 0.062 | 0.063 | 4.16 |
| `listen` | 0.081 | 0.151 | 0.064 | 0.043 | 2.58 |
| `point` | 0.081 | 0.066 | 0.065 | 0.079 | 5.95 |
| `present` | 0.081 | 0.541 | 0.066 | 0.073 | 8.46 |
| `wave` | 0.081 | 0.886 | 0.071 | 0.473 | 6.20 |
| `thumbs-up` | 0.081 | 0.119 | 0.070 | 0.066 | 5.10 |

Every cut and wrap at or under the idle step, the wave's wrap under its own loop step, as before. The gate's seek measurement for `mid` at 1080p with the mask came out at 305.8 ms per frame in this run, against 159 to 236 ms on 2026-11-07; one run, taken straight after the 7.5 min pack, so not yet a regression claim; it is the number WP 2.11 is about.

## 2026-11-14, dev laptop, WP 2.10 batch 2 rendered and packed (clap, celebrate, shrug)

`clap`, `celebrate` and `shrug` keyed in `art/nikki/actions.puppet.yaml` on the new hand model, reviewed on the desk over three rounds the same day before any render. What the rounds settled:

- **Clap.** The far arm is drawn behind the body, so a clap in front of the chest lost the far hand, and one at shoulder height went behind the curls (the head is drawn over both arms). `puppet.svg` gained a stand-in far forearm and hand drawn between the jacket and the near arm (`arm-far-front`, off unless an action shows it, keyed exactly as the far arm; spec 07). The hands are a new side-on `flat` shape with a heel as wide as the wrist and the thumb along it. The arm angles are solved for the wrist positions (contact: the near arm 3 and forearm 94 degrees, the far arm 5 and forearm -111), the hands stand up from the near-level forearms with a 60 to 70 degree wrist bend, and between claps they part upright about 70 px rather than opening into a V; five claps a loop, a bounce and a nod on each.
- **Celebrate.** A 70 px hop in the intro, the near fist (the closed `rest` shape) punched up and out past the hair and pumped three times a loop, the far fist low beside the hip.
- **Shrug.** The first versions held the forearms straight out to the sides and read as airplane arms. Now the elbows are tucked at the sides and lifted 28 px, the forearms point out and toward the camera, foreshortened with `scaleY` 0.55 (the hands with them), with a new palms-up `up` shape; the head sinks 30 px so the neck disappears and tilts 10 degrees, and the near brow rises 32 px with an arch.

**Render.** All ten actions at 2160 in both layers, one action per run (as on 2026-11-14 above): 810 frames per layer, every run clean.

**Pack.** `node scripts/pack-character.ts art/nikki --out packages/assets/characters/nikki --only idle,talk,listen,point,present,wave,thumbs-up,clap,celebrate,shrug`, 810 frames, 27.0 s; no errors or warnings, every action's start and end match home exactly, the largest loop seam 0.023 (celebrate):

| File | MB | MB per minute | Encode s |
|---|---|---|---|
| high.webm (2160) | 7.74 | 17.2 | 139.7 |
| mid.webm (1080) | 3.69 | 8.2 | 67.7 |
| low.webm (540) | 1.68 | 3.7 | 33.2 |
| high.mask.webm | 1.78 | 4.0 | 98.6 |
| mid.mask.webm | 0.79 | 1.8 | 30.5 |
| low.mask.webm | 0.41 | 0.9 | 14.3 |

16.1 MB for 27 s, 36 MB per minute, up from 33 for the seven actions: the three new actions move more of the frame per step than the earlier ones.

**Proofs.** `fixtures/e2e/nikki-actions.e2e.test.ts` (which takes its actions from the packed `info.json`, so the three new ones are covered with no change) and `fixtures/e2e/nikki-gate.e2e.test.ts`: 17 tests passed in 278 s.

| Action | Frames intro+loop+exit | Usual change inside idle | Inside its loop | Across the cut from idle | Across its loop wrap | Mid-loop frame against idle |
|---|---|---|---|---|---|---|
| `talk` | 9+90+9 | 0.081 | 0.330 | 0.062 | 0.063 | 4.16 |
| `listen` | 12+90+12 | 0.081 | 0.151 | 0.064 | 0.043 | 2.58 |
| `point` | 15+45+15 | 0.081 | 0.066 | 0.065 | 0.079 | 5.95 |
| `present` | 15+45+15 | 0.081 | 0.541 | 0.066 | 0.073 | 8.46 |
| `wave` | 12+36+12 | 0.081 | 0.886 | 0.071 | 0.473 | 6.20 |
| `thumbs-up` | 12+45+12 | 0.081 | 0.119 | 0.070 | 0.066 | 5.10 |
| `clap` | 9+45+9 | 0.081 | 0.894 | 0.068 | 0.685 | 4.78 |
| `celebrate` | 12+45+15 | 0.081 | 1.841 | 0.081 | 1.244 | 6.25 |
| `shrug` | 12+30+12 | 0.081 | 0.206 | 0.078 | 0.189 | 5.20 |

Every cut at or under the idle step; every wrap under its own loop step. The six new actions since the gate chained (listen, present, thumbs-up, clap, celebrate, shrug) rendered as an 867-frame draft at 480p. The gate's seek measurement for `mid` at 1080p with the mask: 171 ms per frame this run, inside the 159 to 236 ms of 2026-11-07; the 305.8 ms of the run above was taken straight after a pack and is not a regression.

## 2026-11-15, dev laptop, WP 2.10 the neck, shoulders and torso redrawn; thumbs-up with both hands; ten actions re-packed

Five rounds of desk review the same day, all in `art/nikki/puppet.svg` and `actions.puppet.yaml`, before any render:

- **Neck.** The chin sat level with the jacket's shoulder line, so there was no neck, and the shrug's 30 px head sink set the face into the collar. The whole head (every coordinate and pivot in `part:head`) is 60 px higher. The neck is a path, straight under the jaw and flaring into the shoulders, running down under the top's neckline. The chin casts a shadow across its top, and the far side has a soft edge. The floating under-chin shade was pulled inside the chin.
- **Shoulders and collar.** The sleeves' round caps stood about 40 px outside the jacket and read as humps. The jacket fronts now run out to take in the caps: one curve from the sleeve to a collar that slopes up to the neck and ends in crisp points. The collar is the jacket's own colour, marked by one fold line. The armpits are smooth curves, so a raised arm leaves no corner.
- **Torso.** The top's hem had shown as a flat full-width bar under the jacket. It is now narrower with rounded corners, with a soft shadow cast by the jacket fronts. The jacket has a fold line at its hem, and the near sleeve has a crease on its inner side so the arm reads apart from the body. The sleeve's shading strips sit inside the sleeve.
- **Shrug.** A small dip, then the shoulders pop up past the pose and settle: the arms lift 34 px and the jacket 18 px with them, and the head drops only 13 px, so the neck shortens but the chin stays clear of the collar.
- **Thumbs-up.** Both hands. The far arm mirrors the near one (arm 36, forearm 152 pumping to 142), with a new far `thumb` shape written by the hand generator. The torso lean is gone so the pose is symmetrical.

**Render.** All ten actions at 2160 in both layers, one action per run: 810 frames per layer, 206 s, every run clean.

**Pack.** `node scripts/pack-character.ts art/nikki --out packages/assets/characters/nikki --only idle,talk,listen,point,present,wave,thumbs-up,clap,celebrate,shrug`: 810 frames, 27.0 s, 706 s. No errors or warnings, and every action starts and ends exactly on home. The largest loop seam is 0.024 (celebrate). `info.json` is unchanged.

| File | MB | MB per minute | Encode s |
|---|---|---|---|
| high.webm (2160) | 8.32 | 18.5 | 211.2 |
| mid.webm (1080) | 3.96 | 8.8 | 98.5 |
| low.webm (540) | 1.79 | 4.0 | 60.5 |
| high.mask.webm | 1.73 | 3.9 | 133.9 |
| mid.mask.webm | 0.76 | 1.7 | 50.4 |
| low.mask.webm | 0.40 | 0.9 | 26.6 |

17.0 MB for 27 s (16.1 before). The neck, collar and second hand add detail to the beauty layer; the masks shrank a little.

**Proofs.** Both Nikki e2e proofs were run straight after the pack. `nikki-actions` passed. In `nikki-gate`, the 15 s draft hit its 600 s test timeout and fell to rung 3; the run took 860 s against 278 s on 2026-11-14. Re-run alone 14 minutes later, `nikki-gate` passed all 7 tests in 162 s, with the draft at rung 1. As with the slow seek of 2026-11-14, a run straight after a 12-minute pack is not a measure of the renderer. That makes 17 tests passing.

| Action | Frames intro+loop+exit | Usual change inside idle | Inside its loop | Across the cut from idle | Across its loop wrap | Mid-loop frame against idle |
|---|---|---|---|---|---|---|
| `talk` | 9+90+9 | 0.082 | 0.337 | 0.066 | 0.067 | 4.23 |
| `listen` | 12+90+12 | 0.082 | 0.145 | 0.068 | 0.043 | 2.73 |
| `point` | 15+45+15 | 0.082 | 0.066 | 0.070 | 0.083 | 6.17 |
| `present` | 15+45+15 | 0.082 | 0.542 | 0.070 | 0.074 | 8.59 |
| `wave` | 12+36+12 | 0.082 | 0.886 | 0.076 | 0.476 | 6.40 |
| `thumbs-up` | 12+45+12 | 0.082 | 0.235 | 0.073 | 0.067 | 6.52 |
| `clap` | 9+45+9 | 0.082 | 0.917 | 0.070 | 0.702 | 4.94 |
| `celebrate` | 12+45+15 | 0.082 | 1.880 | 0.085 | 1.267 | 6.29 |
| `shrug` | 12+30+12 | 0.082 | 0.205 | 0.082 | 0.193 | 4.74 |

Every wrap is under its own loop step. Every cut is at or under the idle step except `celebrate`, at 0.085 against 0.082 (it was 0.081 against 0.081 on 2026-11-14), which is within the proof's bound. `point`'s wrap is 0.083 against a loop step of 0.066, about the idle step, as before. The 1080p seek cost with the mask, `mid` file, was 163.2 ms per frame, inside the 159 to 236 ms of 2026-11-07. The six-action draft rendered 867 frames at 480p.

## 2026-11-21, dev laptop, WP 2.10 the lower body and proportions redrawn; ten actions re-packed

Six rounds of desk review between 2026-11-15 and 2026-11-21, all in `art/nikki/puppet.svg`, before any render. The action keys did not change.

- **Rounds 1 to 4 (2026-11-15), legs and face.** The legs are tapered with no knee bulge. The chinos are straight, with a turned-up cuff and a little ankle showing, and the sneakers face front with a heel tab. The top is tucked into a belt with two loops and a brass buckle. The brows are finer, the eyes have lashes, and the shadow under the fringe is gone (it read as a smear across the forehead). The far leg's shade is lighter (0.07, was 0.12).
- **Round 5 (2026-11-19), the pelvis.** It had been a flat plate over the tops of the legs: its lower edge showed as a slanted line across the far thigh, and the belt was wider than the hips. Now the waist is narrower (244 px, was 308), and the hips curve out in one line to their widest at the hip joint and run back into the outer line of the thighs. The far half carries the far leg's shade. The pelvis is drawn before the far arm, so the far hand hangs in front of the hip.
- **Round 6 (2026-11-21), proportions.** Measured on the drawing, her top half was about twice the width of her bottom half (shoulders to hips 1.72 to 1). The legs are thicker (thigh 168, knee 128, ankle 104 px across; were 136, 108, 92) with the same lengths, and the hips wider (332, was 286). Each arm sits 22 px nearer the body, with the jacket shoulders (448, was 492) and the top's shoulder line coming in to match: 1.35 to 1. The forearm and hand coordinates in the hand generator (`art/nikki/preview/hands.mjs`, not committed) moved with the arms, and re-running it reproduces the drawing exactly.

**Render.** All ten actions at 2160 in both layers, one action per run: 810 frames per layer, 176 s, every run clean.

**Pack.** `node scripts/pack-character.ts art/nikki --out packages/assets/characters/nikki --only idle,talk,listen,point,present,wave,thumbs-up,clap,celebrate,shrug`: 810 frames, 27.0 s, 443 s. No errors or warnings, and every action starts and ends exactly on home. `info.json` is unchanged.

| File | MB | MB per minute | Encode s |
|---|---|---|---|
| high.webm (2160) | 8.65 | 19.2 | 137.2 |
| mid.webm (1080) | 4.07 | 9.0 | 52.6 |
| low.webm (540) | 1.83 | 4.1 | 27.6 |
| high.mask.webm | 1.69 | 3.8 | 80.0 |
| mid.mask.webm | 0.74 | 1.6 | 27.7 |
| low.mask.webm | 0.39 | 0.9 | 13.7 |

17.4 MB for 27 s (17.0 on 2026-11-15). The thicker legs add to the beauty layer; the masks shrank a little.

**Proofs.** Both Nikki e2e proofs pass: `nikki-actions` 10 tests in 73 s, then `nikki-gate` 7 tests in 174 s, run one after the other straight after the pack, the gate's draft at rung 1. That makes 17 tests passing. The puppet and pack unit tests pass (38).

| Action | Frames intro+loop+exit | Usual change inside idle | Inside its loop | Across the cut from idle | Across its loop wrap | Mid-loop frame against idle |
|---|---|---|---|---|---|---|
| `talk` | 9+90+9 | 0.087 | 0.342 | 0.069 | 0.069 | 4.17 |
| `listen` | 12+90+12 | 0.087 | 0.172 | 0.072 | 0.041 | 2.69 |
| `point` | 15+45+15 | 0.087 | 0.067 | 0.074 | 0.086 | 5.92 |
| `present` | 15+45+15 | 0.087 | 0.542 | 0.075 | 0.077 | 8.32 |
| `wave` | 12+36+12 | 0.087 | 0.884 | 0.081 | 0.476 | 6.05 |
| `thumbs-up` | 12+45+12 | 0.087 | 0.231 | 0.078 | 0.072 | 6.25 |
| `clap` | 9+45+9 | 0.087 | 0.931 | 0.073 | 0.746 | 4.64 |
| `celebrate` | 12+45+15 | 0.087 | 1.878 | 0.095 | 1.241 | 5.94 |
| `shrug` | 12+30+12 | 0.087 | 0.218 | 0.092 | 0.208 | 4.54 |

Every wrap is under its own loop step, except `point`, whose wrap is 0.086 against a loop step of 0.067, about the idle step, as before. Every cut is at or under the idle step of 0.087 except `celebrate` (0.095) and `shrug` (0.092), both within the proof's bound. The idle step itself rose from 0.082 to 0.087 with the wider hips and legs, which move more pixels in the sway. The 1080p seek cost with the mask, `mid` file, was 167 ms per frame, inside the 159 to 236 ms of 2026-11-07. The six-action draft rendered 867 frames at 480p.

## 2026-12-05, dev laptop, WP 2.10 sit packed (eleven actions)

`sit` rendered at 2160 px (150 frames, beauty and mask, 33.3 s) and packed with the ten actions already there: 960 frames, 32 s, 20.3 MB for the six files (`high` 10.20, `mid` 4.74, `low` 2.12 MB; masks 1.93, 0.84, 0.44 MB), validation silent. The drawing gained shapes for the sit only; eight frames across eight of the ten older actions, rendered from the new drawing, are byte-identical to the frames packed on 2026-11-21. `info.json` gains `sit` (27 to 32 s, loop 28 to 31 s) and `seatY` moves from 1500 to 1612, the top of the seat the review chair was drawn at.

| Action | Frames intro+loop+exit | Usual change inside idle | Inside its loop | Across the cut from idle | Across its loop wrap | Mid-loop frame against idle |
|---|---|---|---|---|---|---|
| `talk` | 9+90+9 | 0.087 | 0.342 | 0.069 | 0.069 | 4.17 |
| `listen` | 12+90+12 | 0.087 | 0.172 | 0.072 | 0.041 | 2.69 |
| `point` | 15+45+15 | 0.087 | 0.067 | 0.074 | 0.086 | 5.92 |
| `present` | 15+45+15 | 0.087 | 0.542 | 0.075 | 0.077 | 8.32 |
| `wave` | 12+36+12 | 0.087 | 0.884 | 0.081 | 0.476 | 6.05 |
| `thumbs-up` | 12+45+12 | 0.087 | 0.231 | 0.078 | 0.072 | 6.25 |
| `clap` | 9+45+9 | 0.087 | 0.931 | 0.073 | 0.746 | 4.64 |
| `celebrate` | 12+45+15 | 0.087 | 1.878 | 0.095 | 1.241 | 5.94 |
| `shrug` | 12+30+12 | 0.087 | 0.218 | 0.092 | 0.208 | 4.54 |
| `sit` | 30+90+30 | 0.087 | 0.141 | 0.069 | 0.072 | 17.09 |

Both Nikki e2e proofs pass (18 tests). `sit` wraps at 0.072 against a loop step of 0.141 and cuts in from idle under the idle step; its mid-loop frame is the furthest from idle of any action, as a seated pose should be. The numbers of the older actions moved a little from 2026-11-21 although their source frames did not: the files were encoded again as one longer video. `celebrate` and `shrug` now cut in at 0.095 and 0.092 against an idle step of 0.087, inside the proof's bound. The 1080p seek cost with the mask, `mid` file, was 166.1 ms per frame, inside the 159 to 236 ms of 2026-11-07. The seven-action draft rendered 1107 frames at 480p; the gate draft 450 frames at rung 1.

## 2026-12-05, dev laptop, WP 2.12 first piece (limb targets, contact check): D17 proof so far

- **Old frames unchanged.** Thirteen stills at 2160 px across all eleven packed actions (two of `idle`, two of `sit`, one of each other), rendered with the new tools, are byte-identical to the frames in `art/nikki/render/` that the pack of the same day was made from.
- **Build time.** The motion check of `listen`, `present` and `thumbs-up` at 480 px: 15.7 and 15.2 s before the change, 15.2 and 16.0 s after (means 15.5 and 15.6 s; about 15 s on 2026-11-10). Inside the 5% limit and inside the spread between runs.
- **Render time.** Nothing under `packages/` changed, so the gate video's per-frame cost is the 166.1 ms measured above today; it is measured again when the WP closes.
- **`sit` against the contact rule** (it was keyed before the rule existed): in the loop both feet, both hands and the hips hold to within 2 px. While she sits down and stands up the feet slide toward each other on the floor, the far foot 14 px and the near foot 16 px at 2160 (frames 2401 to 2420 and 2529 to 2550): the knees come together by moving the shins rather than turning them about the planted feet. Left as packed; to be re-keyed with limb targets if the owner wants it.

## 2026-12-06, dev laptop, WP 2.10 walk packed and sit revised to the motion rules (twelve actions)

`walk` (60 frames, 12.4 s to render at 2160 px) and the revised `sit` (150 frames, 33.5 s) packed with the other ten: 1020 frames, 34 s, 21.7 MB for the six files (`high` 10.89, `mid` 5.07, `low` 2.27 MB; masks 2.06, 0.89, 0.47 MB), validation silent. Eight stills across the older actions are byte-identical to the frames packed before.

| Action | Frames intro+loop+exit | Usual change inside idle | Inside its loop | Across the cut from idle | Across its loop wrap | Mid-loop frame against idle |
|---|---|---|---|---|---|---|
| `talk` | 9+90+9 | 0.087 | 0.342 | 0.069 | 0.069 | 4.17 |
| `listen` | 12+90+12 | 0.087 | 0.172 | 0.072 | 0.041 | 2.69 |
| `point` | 15+45+15 | 0.087 | 0.067 | 0.074 | 0.086 | 5.92 |
| `present` | 15+45+15 | 0.087 | 0.542 | 0.075 | 0.077 | 8.32 |
| `wave` | 12+36+12 | 0.087 | 0.884 | 0.081 | 0.476 | 6.05 |
| `thumbs-up` | 12+45+12 | 0.087 | 0.231 | 0.078 | 0.072 | 6.25 |
| `clap` | 9+45+9 | 0.087 | 0.931 | 0.073 | 0.746 | 4.64 |
| `celebrate` | 12+45+15 | 0.087 | 1.878 | 0.095 | 1.241 | 5.94 |
| `shrug` | 12+30+12 | 0.087 | 0.218 | 0.092 | 0.208 | 4.54 |
| `walk` | 15+30+15 | 0.087 | 1.538 | 0.069 | 1.331 | 3.97 |
| `sit` | 30+90+30 | 0.087 | 0.128 | 0.069 | 0.073 | 16.59 |

Both Nikki e2e proofs pass (19 tests). The 1080p seek cost with the mask, `mid` file, was 167.3 ms per frame, inside the 159 to 236 ms of 2026-11-07: the D17 render-time proof, taken after the limb, contact and follow-through tools were built. `render-puppet --check` reports no motion rule broken in `walk` or `sit`: no foot out of reach, no held foot or hand sliding (the 14 and 16 px foot slide found in `sit` on 2026-12-05 is gone).

## 2026-12-06, dev laptop, WP 2.12 tools complete; all thirteen actions checked against the motion rules

Joint limits, the balance check and the gravity eases were added to limb targets, contacts and follow-through; 54 tests in `scripts/puppet`. Then every keyed action was run through `render-puppet --check` with Nikki's limits and weight map:

| Rule | Result over the thirteen actions |
|---|---|
| Joint limits | None past a limit. The widest turns: an elbow 152 degrees (`thumbs-up`, limit 155), a wrist 72 (`clap`, limit 75), the head 10 (`shrug`, limit 25). |
| Balance | Her centre of weight stays within 23 px of the centre line in every frame of every action (1060 to 1105 in `walk`, the widest); the feet span 928 to 1248. In `sit` the seat bears it from frame 2418 to 2531. |
| Contacts | In the ten actions keyed before the rule, a foot on the floor never moves (0.0 px); the feet leave the floor only in `clap` (14 px, a bounce), `celebrate` (70 px, the hop) and `walk`. |
| Gravity timing | The hop in `celebrate` already rises on `out` and falls on `in`, 70 px in 3 frames up and 4 down, which is what a 7 cm hop takes at 30 fps. |
| Follow-through | On in `think` only. With it on everywhere (a trial, not packed) no rule is broken and no loop gains a seam; the largest joint changes are 21 degrees (`celebrate`, upper arm), 15 (`thumbs-up`, forearms), 14 (`talk`, `wave`), 12 (`shrug`), 11 (`clap`), 10 (`point`), 6 (`present`), under 1 in `listen` and none in `idle`. |

Build time: the full `--check` of 1110 frames in thirteen actions takes 0.2 s. Adding the limits, the weight map and the follow weights to `actions.puppet.yaml` leaves the packed actions' frames byte-identical (checked on stills), because no packed action turns follow-through on.

## 2026-12-06, dev laptop, follow-through on for every action; twelve actions re-packed

At the owner's direction follow-through is on by default and the motion rules are common to every video (D17, amended). `render-puppet` now stops on a broken rule. The eleven moving packed actions were re-rendered with it and all twelve re-packed; `idle` has no keyed joint turn large enough to change.

| Measurement | Result |
|---|---|
| Rules, all thirteen keyed actions | None reported: no limit passed, no contact sliding, her weight over her feet or seat. |
| Loop seams, all thirteen | None. The largest wrap against the usual step: `clap` 0.98 against 0.67, `walk` 1.43 against 1.39. |
| `clap` | Each clap is a contact on both hands, so they meet 3 px apart as keyed; without it the springs left them 12 to 25 px apart at the clap. |
| Pack | 1020 frames, 34 s; high 10.95, mid 5.08, low 2.28 MB, masks 2.08, 0.90, 0.47 MB (21.8 MB); validation silent. |
| Proofs | Both Nikki e2e proofs pass (19 tests). |
| 1080p seek cost with the mask, `mid` file | 166.9 ms per frame on a quiet machine (167.3 before follow-through; range 159 to 236 of 2026-11-07). A first reading of 234.5 ms was taken straight after six encodes with 2.3 of 7.4 GB free and is kept here as the loaded figure. |

Render time has not moved: the renderer plays the same six files at the same sizes.

## 2026-12-06, dev laptop, `think` packed: WP 2.10 done, thirteen actions

`think` approved on its first review and packed with the other twelve: 1110 frames, 37 s; high 11.64, mid 5.38, low 2.42 MB, masks 2.24, 0.97, 0.51 MB (23.2 MB); validation silent. No motion rule reported. Both Nikki e2e proofs pass (20 tests). The 1080p seek cost with the mask, `mid` file, read 198.8 ms per frame, taken straight after the six encodes as the 234.5 ms reading earlier the same day was; inside 159 to 236. The quiet-machine figure of the same day is 166.9 ms; the renderer and the files' sizes per frame are unchanged, so the spread is the machine's load.

## 2026-12-24, dev laptop, WP 4.1 voice: first clips from edge-tts 7.3.1

"Hi, I'm Nikki. This video was made without an editor." at normal speed, made through the built provider, converted to 48 kHz mono WAV:

| Voice | Length | Peak |
|---|---|---|
| `neerja-expressive` | 5.62 s | -4.9 dB |
| `ava` | 3.89 s | -4.6 dB |
| `emma` | 3.98 s | -3.9 dB |
| `jenny` | 5.02 s | -2.7 dB |

The live proof (one clip, its length equal to ffprobe's, a title ending with it) passes.

## 2026-12-25, dev laptop, WP 4.3 mouth movement; Nikki re-packed with speaking versions

| Measurement | Result |
|---|---|
| Pack | 1590 frames, 53 s: the thirteen actions (1110) and 480 frames of speaking versions. high 17.24, mid 8.04, low 3.59 MB, masks 3.28, 1.42, 0.75 MB: 34.3 MB against 23.2. Validation silent. Validating and encoding took 14 min 49 s. |
| Mouth against sound (`nikki-speaks.e2e.test.ts`, 120 frames at 1080p, `wave` then `point`) | All 53 frames in the pauses are the still-mouthed picture, byte for byte. Of the 67 frames where the voice is heard the mouth differs in 57; the other 10 show the smile the mouth passes through. Away from the mouth the largest mean difference in a frame is 0.06 of 255. |
| A 6.9 s 1080p final through the tools, with her speaking | 17.1 s to render, 0.4x real time. |
| Proofs | The five Nikki, puppet and packer e2e files pass on the new pack (35 tests). |

**Correction to the entries of 2026-12-06.** They say every action was re-rendered with follow-through and re-packed. Comparing the packed video and the frames it was made from with what the committed keys give showed that only `talk`, `listen`, `point` and `think` had it; `idle`, `present`, `wave`, `thumbs-up`, `clap`, `celebrate`, `shrug`, `walk` and `sit` had been packed from frames rendered without it. All thirteen are now rendered from the committed keys, so D17 holds for the pack; those nine move a little differently from the previous one (about a frame of lag in `wave`, `present` and `shrug`). The rasteriser crashed (segmentation fault) with three renders at once and not with one.

## 2026-12-25, dev laptop, first real video: the Nikki intro, 39.7 s, by tool calls only

Six scenes with Nikki speaking (`ava`, draft voice), the chair under `sit`, crossfades between scenes: 1191 frames at 1080p30 in 100.8 s (0.39x real time), hardware H.264, -22.9 LUFS, 8.7 MB, no warnings. The project is `videos/nikki-intro/` (ignored by git).

What the app made awkward, none of it changed yet:

- **Text `background` ignores `padding` and `radius`.** The schema takes them, the page draws the colour only (`renderer/src/elements/text.ts`), so a message box needed a separate rounded shape placed in pixels from the text's resolved box.
- **An action cannot be asked to finish.** The last action of an element never plays its exit, so standing up from `sit` needed a second action after it that never starts.
- **Layout reports expected overlaps**: a character with its chair, text with the shape behind it, and the empty margin of a character's frame counted as outside the safe area. Six real scenes gave 15 issues and none was a fault.
- **A character has no size word.** She fills 65% of the height by default; 1.3 was set through `placement.scale`.

## 2026-12-25, dev laptop, WP 2.13: the first video's three faults fixed, and where render time goes

- **Fixed:** a text `background` with `padding` or `radius` is one panel, part of the text's box; `finish: true` plays an action to its end; the layout check measures a character by its body (`bounds` per action in `info.json`, measured from the 1,110 rendered frames without repacking the video) and knows a prop and a panel. The Nikki intro rebuilt with them (`videos/nikki-intro-wp213`, not rendered) has 0 layout issues, against 15, with one element per message box and no action that never starts.
- **Render time per frame at 1080p** (seek and draw in the page, the intro's scenes, `mid` with its mask): 68.8 ms with Nikki, 68.6 ms with Nikki on the chair, 181.6 ms in a crossfade between two Nikkis.
- **Forward decoding, trial** (150 frames of `mid`, `VideoDecoder`, software): colour 1.22 ms, alpha 1.04 ms, mask alpha 0.82 ms a frame, about 3.1 ms for the three run one after another; hardware decoding was slower for each (1.3 to 1.8 ms). The demuxer started for WP 2.11 read both files (1590 frames, 53 keyframes, alpha on every frame) in under 3 ms. So almost all of the 69 ms is the `<video>` seek. Joining colour and alpha and drawing are not in these numbers.

## 2026-12-25, dev laptop, WP 2.11: characters decoded forward

The Nikki intro (`videos/nikki-intro-wp213`, 1191 frames, 1080p30, `mid` with its mask), both paths on the same build:

| Measurement | `<video>` seek | Forward decode |
|---|---|---|
| Whole final render with sound | 100.9 s (0.39x real time) | **27.4 s (1.45x)** |
| Seek and draw, Nikki alone | 68.8 ms a frame | 17.6 ms |
| Nikki on the chair | 69.5 ms | 14.6 ms |
| Crossfade between two Nikkis | 184.5 ms | 41.9 ms |

The two videos compared frame by frame: 57.2 dB PSNR on average, 51.1 dB in the worst frame. In the page, 18 frames differ by 0.04 of 255 on average and by 12 at most, on edges.

A `<video>` guesses Rec. 601 for a stream under 720 lines that names no matrix; `VideoDecoder` reports Rec. 709 at every size. Our packs name none, so the decoder path applies the same guess; without it the 540 px file's colours were visibly off (caught by the synthetic character's colour tests).

A character's box is one level of 255 darker than a flat light background around her, with both paths (seen 2026-12-25 on `#dfe5f1`): the lossy alpha of an empty pixel is not quite 0. Not visible at normal size; left as it is.

## 2026-12-25, dev laptop, WP 2.14: the walk across the frame

Checked on all 74 frames by `render-puppet`: no planted foot moves 1 px, no shoe is 1 px in the floor, the travel in `actions.yaml` agrees with the drawing within 0.5 px. Drawing the frames with their masks at 2160 px takes 25 s. From just outside the left side to `character-left` at scale 1.3 takes 2.3 s with the turn; the loop covers 1060 source px a second.

## 2026-12-26, dev laptop, WP 2.15: Nikki's karate, and the lesson checks

`karate` is 216 frames (7.2 s: 70 in, a 72-frame loop, 74 out), drawn by `side/karate.mjs`, in place. Checked on every frame by `render-puppet`: no planted foot moves 1 px, no shoe is 1 px in the floor, no knee changes more than 18 degrees a frame outside the kick (45 inside it), and the lesson checks report nothing; the front foot does not move from the first frame to the last. On their first run the lesson checks found two faults in the draft before the owner saw it (the foot flipping on the way down from the kick, a punch leaning past 6 degrees); the approved `walk-across` passes them with its 74 frames unchanged. Drawing karate's frames with their masks at 2160 px takes 94 s. The full pack is now 15 actions, 1880 frames, 62.7 s, 42.2 MB over its three sizes and masks (it was about 37 MB); `high.webm` took 672 s to encode and its mask 410 s. Through the app, two 10 s scenes of karate (left, and mirrored on the right in coral) rendered at 1920x1080 in 9.5 s. Tests on the installed pack: unit 379, browser 71, e2e 63 passed and 1 skipped (the live voice test). The owner approved the draft's look on 2026-12-25 and the app's clip on 2026-12-26.

## 2026-12-26, dev laptop, WP 2.16: the human body model on Nikki's walk and karate

Sources read today: joint ranges from the CDC Normal Joint Range of Motion Study's means for ages 20 to 44 (Soucie et al. 2011); body masses and centres from de Leva 1996 as tabulated by BMClab. Shoulder extension and the neck are AAOS values as quoted by secondary tables, and the wrist is from WikEM, which names no source: those three are lower confidence. No weight-bearing ankle value was found, so the ankle's range is the unloaded one (13.8 degrees up for a woman), which is strict for a bent standing leg.

Nikki's body file gives her 1.65 m from crown to floor (1754 px), a design value, not a measurement. Her centre of weight standing is 52 percent of the way up, over the middle of her feet.

`walk-across`, 43 of 74 frames fully side-on: every joint inside a person's range (hips -12.9 to 25.8, knees 3.6 to 59.6, ankles -13.7 to 25.3, shoulders -32 to 24, elbows 2 to 20 degrees); the legs reach 0.26 percent past their length at most; balance holds on every frame once speed and the landing foot are counted. Judged standing still it would fail by up to 125 px in each step, which is why balance is judged moving.

`karate`, 172 of 216 frames side-on, four findings on the approved action, left as they are for the owner to decide: the near (back) ankle pulls up 43 degrees through the fighting stance and 58.1 at frame 2948 (a person's goes 13.8); the near hip swings back 20.7 degrees at frame 2873 (18.1); the far ankle pulls up 18.1 degrees at frame 2916 while she stands on it for the kick (13.8); and at frames 2908 to 2911 her weight is carried 121 px past her front foot as she drives into the kick. The owner's decision the same day: the stepping foot is fixed (carried with its ankle inside its range, landing on its ball at 43 to 47 degrees of heel lift, the heel then coming down over five frames; the same when it leaves for and returns from the kick), and the rest is kept and marked in `meant`. With that, karate reports nothing.

Before that fix the 74 walk frames and 216 karate frames were identical to the installed ones by SHA-1 (`4c304c85...`, `c2b08cfa...`); only what the modules report to the checks had grown. The walk still is.

Karate re-packed and installed the same day, after the owner's review of the fixed foot and one correction from it: through the kick she stands tall on a straight leg (the standing knee is 13 degrees at the kick, was 40). That took the standing ankle back inside its range, so its mark was dropped; the back ankle and hip of the stance and the drive into the kick stay marked. Karate's frames are now `d100f51f...`. The pack is 1880 frames, 42.2 MB (high 21.28, mid 9.99, low 4.48 MB; masks 3.90, 1.70, 0.90). The encodes took about 8 minutes of working time; the laptop slept through most of the 2 h 40 min the high stream was open, and an earlier run was stopped at its start for low memory. Through the app, two 10 s scenes at 1920x1080 rendered in 10.6 s. On the installed pack: unit 390, browser 71, e2e 63 passed (the live voice test skipped).

Motion split from artwork the same day: the walk solver, the walk across and karate moved to `scripts/puppet/side/` and take a body file. Checked by SHA-1 over every frame the modules draw: the 74 walk frames are `4c304c85...`, the same as before the body model and as installed on 2026-12-25; the 216 karate frames are `d100f51f...`, the same as packed today. What the walk reports to the checks differs by at most 9e-16. Unit 390 passed. The installed pack was not rebuilt, because no frame changed.

The test body, the same day (`fixtures/characters/test-body`, tests only): legs 670 px against Nikki's 800, hip to shoulder 434 against 354, head 370 against 276, drawn as lines and circles from its body file. Its walk was fitted by `fit.mjs` in four runs of about 5 s each (stride 900 px against her 1060; fit cost 2956, where refitting Nikki's own walk gives 3043). With no pose made by hand it walks across (74 frames) and does karate (216 frames) with every motion rule, lesson check and body-model check kept. One thing had to become general for that: stepping up out of the stance, its ankle would have landed 14.3 degrees pulled up, so a stepping foot now lands on its ball when the body's ankle cannot take a flat landing (1.7 degrees of heel lift here; Nikki's lands flat as before and her frames are unchanged). Given a man's ranges the same karate is reported: the punching elbow passes straight by 3.9 degrees where a man's gives 0.8. Left as it is until a male character is made. The movement library is the shared code itself (`scripts/puppet/side/`), with the measured walk curves in `gait.mjs` as its first entry; no separate data format was made. Unit 398 passed.

## 2026-12-26, dev laptop, WP 2.17: the front view against the body model, and one weight list

Report only, on Nikki's 13 front-view actions (1110 poses): balance holds on every frame with her own weight map and with the model's weights; her declared limits are kept. Two turns pass a woman's average range in the model: both elbows 152.3 degrees against 150 in thumbs-up (frame 1213), and the wrist 70.7 in clap and 69.5 in wave against 60 (the model's lower-confidence, second-hand number). Left as they are, with the owner's agreement: a front-view turn is measured on screen, not as the joint's real bend, and the actions were approved by eye.

Her weight map added up to 100.6 and was a second list beside the model's. Each point in `balance.masses` now names a model segment (`segment`, with `share` where a segment is drawn as several parts) and its weight is read from `human.yaml`; a written `weight` remains for a figure that is not a person. Total now 99.99. All 1110 front-view poses have the same SHA-1 before and after (`0aebbfe0...`), no rule is reported, and the pack was not rebuilt because balance is a build-tool check and draws nothing.
