# Implementation plan: Oratostudio

**Status:** approved 2026-10-29 with two changes (D14): Stage 0 runs risk first (0.1, 0.3 + 0.4, 0.5, then 0.2) and development moves to Node 26 LTS. Drafted 2026-10-27, revised the same day after an audit (slot-table test, frame-accuracy check, scripted proofs, fonts and fixture media, palette, crash recovery). **Progress:** Stage 0 complete. WP 0.1, 0.3, 0.4, 0.5 and 0.2 merged to `main` on 2026-10-29; Stage 0 gate passed on the measurements in `04-decisions` (real GPU in headless Chrome, rung 1 at 3.6x real time). Next: Stage 1, WP 1.0 thin vertical slice. Executes `05-roadmap.md` against `07-technical-spec.md`. Work packages (WP) are ordered; each names the files it creates, what it does, and the proof that it is done. No dates. Stages 0 and 1 are planned in full because they are next; later stages are outlined and will be expanded when their stage opens.

---

## 1. Environment, verified today

| Item | Found | Consequence |
|---|---|---|
| Node | 26.13.0 (was 20.16.0) | 20.16 was too old for Vite 7 (needs 20.19 or newer), which current Vitest pulls in. Replaced 2026-10-29 by Node 26 LTS rather than pinning Vite 6 (D14). Runtime packages keep `engines: ">=20"`. |
| pnpm | 10.10.0 | ok |
| Python | 3.9.2 | enough for `edge-tts` and `faster-whisper` (Stages 3 and 4) |
| ffmpeg | 8.1 full build on PATH, has `h264_nvenc`, `libx264`, `libvpx-vp9`, `aac` | Use the system ffmpeg when present; `ffmpeg-static` only as a fallback for other machines. `h264_nvenc` failed on driver 457.49 (`Cannot load cuMemAllocAsync`) and works on 621.01: 10 s of 1080p30 in 2.6 s. `libx264 -preset veryfast` does the same in 3.5 s, so rung 3 is faster than real time with or without the GPU. Measurements in `04-decisions`. |
| Chrome | `C:\Program Files\Google\Chrome\Application\chrome.exe` | Playwright `channel: 'chrome'` will find it; the channel is also required for H.264 and AAC decode, which Playwright's own Chromium lacks |
| GPU | GeForce GTX 1650 Ti 4 GB, driver 621.01 (CUDA 13.5), updated 2026-10-28 from 457.49 | NVENC verified in ffmpeg 8 after the update. Chrome's hardware WebCodecs encoder is checked in WP 0.4, faster-whisper's GPU mode in the captions WP (ctranslate2 needs CUDA 12 or newer). Everything still runs on the software rungs on machines without NVIDIA. |
| RAM | 7 GB usable (doc 01) | One render job at a time; characters at `mid` size by default |
| Repo | `D:\workspaces\oratostudio`, own git repo, remote `github.com/sharmatrapti/oratostudio`, contains `docs/` and README | WP 0.1 adds the workspace on top of it |

## 2. Decisions needed before WP 0.1 (defaults in bold)

1. **Git:** done (D11). Own repository at `D:\workspaces\oratostudio`.
2. **Spec open items:** accepted as written (D12).
3. **TTS and STT:** edge-tts and faster-whisper first (D12).
4. **First character:** named Nikki (D13); her brief is designed when Stage 2 opens, and the art track starts then.
5. **Node:** 26 LTS for development (D14), installed 2026-10-29.
6. **Stage 0 order:** risk first, 0.1, 0.3 + 0.4, 0.5, then 0.2 (D14). See section 4.

Nothing else is open. Work starts with WP 0.1.

## 3. Working agreement

- One branch per work package, squash-merged to `main` with the WP number in the commit title. I commit; nothing is pushed unless you ask.
- Every WP ends with its proof run and the result pasted into the commit body (into the PR description once `gh` is logged in) or, for measurements, into `04-decisions`.
- Spec first: if a WP needs a schema or tool change not in `07-technical-spec.md`, the spec is edited in the same PR.
- Vertical slice before breadth: the MCP loop (prompt to MP4) works end to end on a tiny feature set before any feature is widened.
- Nothing from `docs/discovery-4.0` is imported by package code.

---

## Stage 0: Foundation

### WP 0.1 Repository bootstrap
**Creates:** `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.config.ts`, `.gitignore`, `.editorconfig`, `.prettierrc`, `eslint.config.js`, `packages/*/package.json` skeletons (`scene-schema`, `renderer`, `render-host`, `mcp-server`, `assets`), `packages/assets/fonts/<family>/` with one OFL font (Inter or a similar open sans) and its `LICENSE`, `fixtures/media/` with a CC0 or self-made logo PNG, background image and a short voice WAV for the M0 fixture (with a `SOURCES.md` naming where each came from), `scripts/`, `README.md`.
**Does:** pnpm workspace in the existing repo; strict TS; tsup build for Node packages; Vite + `vite-plugin-singlefile` configured for the renderer; vitest `test.projects` for `unit`, `browser` and `e2e` by file pattern (spec section 2); `pnpm test`, `pnpm test:browser`, `pnpm test:e2e`, `pnpm build`, `pnpm lint` scripts; `engines >= 20`; `ffmpeg-static` and `ffprobe-static` as dependencies of `render-host`, used only when PATH has neither.
**Pitfalls found in review (2026-10-29), handled in this WP:**
- Node 26 in `.nvmrc`; Vite 7 refuses Node 20.16 (D14).
- pnpm 10 skips dependency install scripts, so `ffmpeg-static` and `ffprobe-static` would install without their binaries and the fallback would be silently missing. List them and `esbuild` under `pnpm.onlyBuiltDependencies`.
- `.gitattributes`: `* text=auto eol=lf`, and png, wav, webm, mp4, ttf, woff2 marked binary, so Windows line-ending conversion never touches golden frames or fixture media.
- `test:browser` and `test:e2e` run with `--passWithNoTests` until WP 0.3 and 0.4 add real tests; vitest exits non-zero on an empty project otherwise.
- No `playwright install`: `channel: 'chrome'` uses the installed Chrome.
- Fixture media generated by scripts (logo and background by ffmpeg or a small script, voice WAV by edge-tts), so `SOURCES.md` says self-made; Inter from its official release under the OFL.
- `zod@3` pinned explicitly; npm's default is now zod 4.
**Proof:** `git clone -b wp-0.1-bootstrap` of the local repo into a temp folder, `pnpm install && pnpm build && pnpm test` green with one placeholder test per package, and `ffmpeg-static`'s binary present in the clone.
**Done 2026-10-29** (commit `c1c0188`). Pins differ from the draft: Vite 8 not 7, Vitest 5, tsup 9, TypeScript held at 5.9 because typescript-eslint rejects 6.1+; table in spec section 2. edge-tts 7.3.1 installed for the voice fixture.

### WP 0.2 Scene schema and resolver
**Creates:** `packages/scene-schema/src/{scene.ts, elements.ts, animation.ts, vocabulary.ts, slots/*.json, resolve.ts, nearest.ts, index.ts}`, `fixtures/scenes/{m0.json, ten-edits-start.json, invalid-*.json}`.
**Does:** zod schema per spec section 3 including `settings.palette` with defaults; JSON Schema export; vocabulary enums and synonym table with `nearest()`; slot tables per spec 5.2; `resolveScene()` turning words, slots and relative timings into pixels and global seconds (text fit needs font metrics, so it takes a `measure` function; a table-based mock for tests); timing dependency graph with cycle and unknown-id detection.
**Proof:** unit tests: valid fixtures parse; each invalid fixture fails with a message naming the field and a nearest value, including `invalid-timing-cycle.json` (`t1 after t2`, `t2 after t1`) which names both ids; `resolveScene(m0)` matches a stored expected JSON; changing aspect 16:9 to 9:16 moves every slot-placed element; a slot-table test asserts the design rules in spec 5.1 for all three aspects (every non-exempt slot inside the safe area, titles inside title-safe, the listed slot pairs disjoint, nothing but `full-bleed` and `character-*` in the 9:16 platform zones).
**Done 2026-10-29.** 47 unit tests in `packages/scene-schema/test` (schema, resolve, slots, nearest). Nine invalid fixtures, each asserted on path and message. `fixtures/scenes/m0.resolved.json` is the stored expected output (vitest file snapshot). Resolver semantics fixed in code and tests: `duration` omitted on a video or audio element means the asset's (trimmed, speed-adjusted) length, otherwise `until end`; an `auto` scene ends at the last element with a definite end and errors when none has one; scene starts subtract the incoming transition's duration; relative timings resolve in global seconds so cross-scene references work. Slot tables as written in spec 5.2 pass every design rule unchanged. Text fit uses a word-wrap mock measurer until WP 1.4 wires the page's `measureText`.

### WP 0.3 Throwaway renderer page
**Creates:** `packages/renderer/{index.html, src/main.ts, src/api.ts, vite.config.ts}`.
**Does:** Vite single-file build; `window.renderer` with `load`, `seek`, `capture('png'|'rgba')`, `probe`, and `encode.start/frame/finish` (WebCodecs + chunk streaming over a WebSocket URL passed by the host); draws a coloured rectangle moving with GSAP and the time stamp. No Fabric yet; this proves the host loop, not the scene graph.
**Proof:** `pnpm --filter renderer build` emits one HTML file under 1 MB; a `browser` test loads it in Playwright, calls `renderer.seek(1.5)` and `capture('png')`, and asserts the rectangle's pixel colour at its expected position and the background colour where it was at `t = 0`.
**Done 2026-10-29** (commit `5419f05`). Bundle 77 KB. The page also carries the rung 1/2 encoder (`encode.*`) and the rung 3 raw stream (`raw.*`) with ack back-pressure, so 0.4 had nothing to add on the page side.

### WP 0.4 Render host: launch, probe, asset server, encode ladder
**Creates:** `packages/render-host/src/{browser.ts, assetServer.ts, probe.ts, frameLoop.ts, encode/{rung1-webcodecs.ts, rung3-ffmpeg.ts, mux.ts}, ffmpeg.ts, index.ts}`.
**Does:** Playwright launch with `channel: 'chrome'` (required for GPU and for H.264/AAC decode, spec 8.1), the D6 flags and the headed-offscreen fallback; local HTTP asset server with `Range` and a per-session token; `probe()` per spec 8.2 writing `probe.json`; frame loop `seek -> encode|capture`; rung 1 (page WebCodecs, chunks plus the first chunk's `decoderConfig.description` over `ws` to Node, `mp4-muxer`), rung 2 (same, software flag), rung 3 (RGBA over `ws` to `ffmpeg -f rawvideo`, `h264_nvenc` when the probe's test encode succeeds, else `libx264`); `findFfmpeg()` and `findFfprobe()` preferring PATH, then the static packages. The NVENC check is a real one-second test encode, not an `-encoders` grep (the grep passed on this laptop while the encode fails, see `04-decisions` Measurements).
**Proof:** `pnpm --filter render-host probe` prints the probe JSON; `pnpm --filter render-host demo --rung 1|2|3 --seconds 5` on each rung either produces an MP4 that `ffprobe` reports as 30 fps, 150 frames, H.264, or exits with a message naming why the rung is unavailable on this machine; at least one rung produces the file.
**Done 2026-10-29** (commit `694cc47`). All three rungs produced the file (rung 1 3.4x, rung 2 3.0x, rung 3 0.2x real time at 5 s). The proof also lives as `packages/render-host/test/ladder.e2e.test.ts`. Audio graph (WP 1.5) and previews (WP 1.7) are the remaining render-host work.

### WP 0.5 Stage 0 measurement and gate
**Does:** run probe and the three rung demos at 1080p30; record GPU string, hardware encode yes/no, seconds per 10 s of video per rung in `04-decisions` under a dated "Measurements" heading. If SwiftShader: try the driver update, then headed-offscreen, record both.
**Proof:** the Stage 0 exit gate in the roadmap, with numbers written down.
**Done 2026-10-29.** Numbers under "2026-10-29, dev laptop, Stage 0 gate" in `04-decisions`: headless Chrome on the real GPU (no SwiftShader, no headed fallback needed), hardware WebCodecs config supported, 10 s of 1080p30 in 2.77 s on rung 1. Rung 3 measured at 0.2x real time because Chrome's WebSocket send caps near 80 MB/s; D6 corrected with a date.

---

## Stage 1: Core engine + MCP server (Milestone 1)

### WP 1.0 Thin vertical slice
**Creates:** `packages/mcp-server/src/{server.ts, project.ts, history.ts, tools/{project_open.ts, element_add.ts, render_video.ts, render_probe.ts}, index.ts}`, `.mcp.json` at repo root, first Fabric-based renderer (`text` only, no animation).
**Does:** MCP server over stdio; project folder create and open; `scene.json` atomic write and history snapshot; `element_add` for text in a slot; `render_video` draft via the ladder; `render_probe`. Registered in `.mcp.json` as `oratostudio` so Claude Code in this repo can call it.
**Proof:** in Claude Code: "open a project at fixtures/out/slice, add a title saying Hello in title-center, render a draft" produces an MP4 with the text (video only; audio arrives in WP 1.5). The in-process tool-contract test does the same without a model.
**Done 2026-10-29.** Fabric 7.4.0 (D15). Renderer split into `scene.ts` (StaticCanvas, GSAP timeline, visibility by global time), `elements/{base,text}.ts`, `fonts.ts`, `encode.ts`, `probe.ts`, `capture.ts`; the throwaway rectangle is gone. Render host: `session.load(scene)` with a hash, `assets` and `project` mounts, `demoScene()` for the probe and CLI, `renderVideo()` with the draft size rule. MCP server: `project.ts`, `history.ts`, `host.ts`, `errors.ts`, the four tools, `createServer()` for tests and the stdio `main`. `.mcp.json` registers `oratostudio`. Proofs: `packages/mcp-server/test/tools.test.ts` (contracts on the in-memory transport, 10 tests), `slice.e2e.test.ts` (the slice through the server, MP4 probed and one frame checked for the title inside its slot), `packages/renderer/test/page.browser.test.ts` (title inside `title-center`, gone outside its time window), and the same three calls over the real stdio binary; numbers in `04-decisions`. Deferred to later WPs as planned: `measureText`, the linter, descriptions generated from markdown, crash relaunch test.

### WP 1.1 Renderer elements
**Creates:** `packages/renderer/src/elements/{text.ts, image.ts, shape.ts, video.ts, audio.ts, base.ts}`, `src/scene.ts` (Fabric StaticCanvas, element factory, `updateAtTime`), `src/fonts.ts`.
**Does:** one Fabric object per element; text via `Textbox` with the bundled font and web fonts through `FontFace` from the asset server; image and video with `cover`/`contain`; alpha WebM through `<video>`; shape rect and rounded; audio elements not drawn. Video decode is forward-only per spec section 7 (advance, do not seek, except on a backward jump or scene cut), awaited before draw.
**Proof:** golden-frame tests on `fixtures/scenes/elements.json` at four times, `pixelmatch` under threshold; an alpha WebM over a coloured background shows transparency in the golden frame; frame accuracy: a 10 s fixture video with a burnt-in frame counter (generated by ffmpeg `drawtext` in the test) shows counter `n` at frame `n` for all 300 frames; decode speed for that clip at 1080p recorded in `04-decisions`. If the counter test fails, the WebCodecs `VideoDecoder` fallback named in the spec is built in this WP before it closes.
**Done 2026-10-29.** `elements/{image,shape,video}.ts` plus `assets.ts`; `fonts.ts` also loads `kind: 'font'` assets under their id. Resolver gains `assets`, resolved `stroke` and `textBackground`. Fixtures: `fixtures/scenes/elements.json`, goldens at 960x540 under `fixtures/golden/`, test clips generated by `scripts/fixture-clips.mjs` into the gitignored `fixtures/media/gen/` (the counter clip encodes the frame number as bit boxes so the test reads it from pixels, no OCR). Proofs in `packages/render-host/test/elements.browser.test.ts` (needs the asset server for Range requests): four goldens, alpha WebM over brand blue, 300 of 300 counter frames right, backward jump and last frame right. Counter test passed, so the `VideoDecoder` fallback was not built; the measured speed (0.56x real time for a full-frame clip) is an open point in `04-decisions`. Found and fixed on the way: `logo.png` had been fully transparent since WP 0.1. Text `background` is colour only until WP 1.4 (padding and radius).

### WP 1.2 Animations
**Creates:** `packages/assets/presets/animations/*.json`, `packages/renderer/src/animation/{compile.ts, split.ts}`.
**Does:** preset JSON (`properties[].keyframes[]`, `$param`) compiled to GSAP tweens nested on the paused timeline; in, out, loop; `-back`, `-bounce`, `-elastic` variants through ease; split text by word and letter with stagger (one Fabric object per fragment created at `load`).
**Proof:** golden frames mid-animation for every preset in the vocabulary (one fixture generates them); a loop at `t` and `t + period` matches.

**Done 2026-10-29.** 23 preset files (`<type>-<name>.json`), the `Preset` schema in scene-schema, `renderer/src/animation/{presets,compile,split}.ts`. Design settled in spec 3.3: per-animation state objects composed at seek, variants as ease substitution that skips opacity, finite loop repeats, split fragments placed by the browser's `measureText`. Proof in `render-host/test/animations.browser.test.ts`: three golden sheets (`fixtures/golden/animations-{in,out,loop}.png`, one 320x180 tile per vocabulary name mid-animation, each tile checked to differ from its resting frame), every loop identical at `t` and `t + period` and after seeking away and back, `in` and `out` leaving the object at its resting pose, split text at rest within 0.2% of the unsplit Textbox for words and letters, and goldens of a word and a letter stagger in flight. WP 1.1 goldens unchanged. Seek cost with animations recorded in docs/04.

### WP 1.3 Transitions
**Creates:** `packages/renderer/src/transitions/{index.ts, gl.ts, fallback2d.ts}`, `packages/assets/presets/transitions.json`.
**Does:** scene-boundary rendering into two offscreen canvases; gl-transitions shader pass on WebGL2 for the vocabulary names mapped to gl-transitions entries; `cut` and `fade` in 2D; automatic 2D fallback when the probe reports software WebGL and the name has a 2D equivalent, else render with a warning in the result.
**Proof:** golden frames at 25%, 50%, 75% of a `crosszoom` and a `fade`, thresholds set on the hardware WebGL path; on software WebGL the same frames only need to render without error (spec section 11); the render result carries `warnings: []` on hardware WebGL.

**Done 2026-10-29.** `renderer/src/transitions/{index,gl,fallback2d}.ts`, `packages/assets/presets/transitions.json`, gl-transitions 1.43.0 bundled (page 547 KB). Design in spec section 7. Proof in `render-host/test/transitions.browser.test.ts`: goldens of `crosszoom` (WebGL) and `fade` (2D) at 25, 50 and 75% (`fixtures/golden/transition-*.png`) on the GTX 1650 Ti; the crossfade and the four wipes drawn by WebGL and by the 2D fallback agree within 1% of pixels at 30, 50 and 80%; each wipe uncovers its named side; frames outside the window and a `cut` either side of mid-window equal the scenes alone; a draft `renderVideo` with a crosszoom returns `warnings: []`. A second session forced onto SwiftShader (`--use-angle=swiftshader`) picks the 2D crossfade without a warning, keeps `crosszoom` on WebGL with one warning, and renders every sampled frame. Frame costs recorded in docs/04.

### WP 1.4 Layout: fit, ops, linter, overlay
**Creates:** `packages/scene-schema/src/layout/{fit.ts, ops.ts, lint.ts}`, `packages/renderer/src/{measure.ts, overlay.ts}`.
**Does:** text shrink-then-wrap against role minimums, measured only by the page's `measureText` on the real `Textbox` (spec 5.1) and cached by the host, with fonts pre-measured at startup; stack with gap; relative ops persisted as `nudge`, `scale`, `alignTo`; the linter function (`lint(resolvedScene, t)`) per spec 5.3, with the character bottom-edge and captions exemptions; overlay layer drawing thirds, safe areas, slot outlines, element ids and boxes. The `layout_report` and `render_frame` tools wrap these in WP 1.6.
**Proof:** unit tests for overlap, overflow, out-of-safe detection on crafted fixtures; a `browser` test asserts the mock metrics table and the page's `measureText` give the same line count for every fixture string; a golden frame of `renderer.overlay(...)` + `capture()` through the render host (not the tool, which does not exist yet); the ten-edit fixture, driven through the schema ops directly, ends with zero linter issues after the scripted edits.

**Done 2026-10-30.** `scene-schema/src/layout/{fit,ops,lint}.ts` and `inter-metrics.json`, `renderer/src/{measure,overlay}.ts`, `render-host/src/measure.ts` (`resolveWithPage`), `scripts/gen-inter-metrics.mjs`; `placement.alignTo` in the schema. Design in spec 5.1 and 5.3. Proof: `scene-schema/test/layout.test.ts` (crafted overlap, overflow, maxLines, out-of-safe, title-safe and contrast fixtures; every op; alignTo cycle; the ten edits through the ops with zero issues after each, with the mock) and `render-host/test/layout.browser.test.ts` (mock and page give the same line count on all 69 fixture specs across 16:9, 9:16 and 1:1; drawn text sits on its resolved box; golden `fixtures/golden/layout-overlay.png`; the ten edits again with page measurement, zero issues after each). The ten edits first failed at edit 10 (9:16): a centred title with its stacked subtitle overran the slot into the lower third, which led to anchoring stacks as one block. WP 1.1 to 1.3 goldens unchanged. Timings in docs/04.

### WP 1.5 Audio graph and final mux
**Creates:** `packages/render-host/src/audio/{stems.ts, mix.ts, mux.ts}`.
**Does:** per-element stems cached by key, `adelay` + `amix`, `loudnorm` on final only, AAC mux for MP4, Opus for WebM alpha; draft at 480p without normalisation; audio in parallel with the frame loop.
**Proof:** `ffprobe` on a final render shows one video and one audio stream with equal duration within one frame; a fixture with two overlapping clips and fades matches a stored loudness measurement (`ebur128`) within 1 LU.

**Done 2026-10-30.** `render-host/src/audio/{stems,mix,mux,run}.ts`, audio sources from project tracks, scene audio elements and videos with sound; `render_video` mixes in parallel with the frame loop and reports `audio`. Fixtures: two sine tones and a clip with sound generated by `scripts/fixture-clips.mjs`; stored loudness in `fixtures/audio/loudness.json`. Proof in `render-host/test/audio.e2e.test.ts`: a 4 s final render probes as one H.264 and one AAC stream, both 4.000000 s; the two-tone fixture with fades matches its stored ebur128 measurement within 1 LU for the raw (draft) and normalised (final) mix; the second render reuses all three stems; a silent scene renders video only; WebM mux gives VP9 + Opus. Unit tests cover the stem, mix and mux arguments and source collection. Numbers in docs/04.

### WP 1.6 Full MCP tool set and resources
**Creates:** remaining `packages/mcp-server/src/tools/*.ts` (`project_settings`, `scene_add`, `scene_edit`, `element_edit`, `element_remove`, `media_import`, `layout_report`, `render_frame`, `render_contact_sheet`, `history`), `src/resources/*.ts`, `tools/*.md` description sources, `src/errors.ts`.
**Does:** all 14 M1 tools per spec 6.1; `project_open` seeds `settings.palette` with defaults and `project_settings` patches it, so `brand` and the other colour tokens resolve in M1; resources `scene://current`, `scene://resolved`, `style://guide` (generated from the schema), `slots://*`, `presets://*`; descriptions with examples generated from the markdown sources; error formatter with `nearest()`; browser and ffmpeg failure handling per spec 6.4 (stderr tail, page relaunch on the next call, `.part` outputs); `media_import` probing with `findFfprobe()`.
**Proof:** tool-contract tests: every example in every description executes and validates; every tool rejects a malformed call with a message containing a nearest value; `history` undo and redo restore exact snapshots; a test kills the page process mid-call and the next `render_frame` succeeds after an automatic relaunch.

**Done 2026-10-30.** 14 tools, 8 resources, `tools/*.md` description sources, `src/{descriptions,words,mutate,resources}.ts`, a `Host` interface with a browserless `MockHost` for unit tests, history with a cursor, crash racing, `.part` outputs, `renderer/src/contactSheet.ts`. Design in spec 6. Proof: `mcp-server/test/contract.test.ts` (every tool has a description with filled vocabulary and examples for itself; every example of the ten browserless tools executes and leaves a valid scene; one malformed call per tool with input fails with its nearest value and leaves `scene.json` untouched; undo and redo restore byte-identical snapshots and an edit after undo drops the redo branch; resources), `tools.browser.test.ts` (the examples of `render_frame`, `render_contact_sheet`, `media_import` and `render_probe`; PNG sizes; media probing of a video with sound and an alpha WebM; the page process crashed with CDP `Page.crash` during a final render fails that call with a relaunch message and no file under a final name, and the next `render_frame` succeeds on a relaunched browser), `tools.e2e.test.ts` (both `render_video` examples give video plus audio and no `.part` leftovers). The real stdio binary lists 14 tools and 8 resources. Deferred: `render_video` `range` and `scene`.

### WP 1.7 Previews
**Creates:** `packages/render-host/src/preview.ts`, `packages/renderer/src/contactSheet.ts`.
**Does:** `render_frame` at preview width via CSS scale of the same canvas; contact sheet composed in the page (second canvas) with time and scene stamps; both returned as PNG image content; warm browser reuse keyed by scene hash.
**Proof:** warm `render_frame` under 1 s and contact sheet under 5 s on the dev laptop, numbers recorded; the PNGs appear as images in Claude Code.
**Done 2026-10-30.** `render-host/src/preview.ts` (`previewFrame`, `previewSheet`, `previewSize` with load timing), `renderer.preview` and a tile size for `renderer.contactSheet` in `renderer/src/contactSheet.ts`, overlay `scale`. The previews stopped re-resolving at the preview size: the page holds the scene at the project size (the one the render draws) and scales each frame down in a second canvas, so the scene stays loaded across previews until an edit changes its hash. Proof in `mcp-server/test/previews.browser.test.ts`: warm `render_frame` median about 31 ms (max 39), first after an edit about 60 ms, cold about 1 s, 12-tile sheet about 0.2 s, 48 tiles with overlay under 0.9 s, and a full-width preview equal to the stage pixel for pixel; numbers in docs/04. Over the real stdio binary the calls return `image/png` content (27 ms warm). Seeing them as images in a Claude Code chat needs the `oratostudio` server connected there; it is checked during the WP 1.8 manual run.

### WP 1.8 Milestone 1 acceptance
**Creates:** `fixtures/e2e/{m0.test.ts, ten-edits.test.ts}`, `README.md` quickstart.
**Does:** M0 video through the server end to end; the ten edits (PRD section 7) as a scripted test with `layout_report` zero issues after each; manual run of the same ten prompts in Claude Code, transcript saved under `docs/acceptance/m1/`; measurements written to `04-decisions`.
**Proof:** the Milestone 1 acceptance list in `04-decisions`, every line checked, with recorded numbers and any failed rung named.
**Scripted half done 2026-10-31.** `fixtures/e2e/m0.e2e.test.ts` builds doc 01's M0 video with tool calls only, probes the machine, renders the final MP4 (H.264 and AAC, streams equal within a frame, -22.7 LUFS), checks the video frame against `render_frame`, and renders 10 s of 1080p30 at 1.76x real time through the server. `fixtures/e2e/ten-edits.e2e.test.ts` runs the ten PRD edits as one call each with no pixel values, `layout_report` zero issues after each, undo byte-exact, and the 9:16 result rendered. The test files are named `*.e2e.test.ts` to match the e2e project; the start scene is `fixtures/scenes/m1-acceptance-start.json` (colour background, decided for edit 6). Found on the way: single-pass loudnorm left the voice-over at -22.0 LUFS, so final renders now normalise in two passes (spec 8.4); contact-sheet stamps hid corner content, so they moved to a band under each tile. The README has the quickstart. 

**Done 2026-10-31.** The manual run in Claude Code (`docs/acceptance/m1/README.md`; `scripts/acceptance-m1.mjs` prepares the project) is in `docs/acceptance/m1/transcript.md`: one edit call per prompt chosen from the descriptions alone, no pixel values, no issues, previews as images in the chat, undo, redo and a 9:16 draft. Milestone 1 is accepted.

---

## Stage 2: 2D characters (Milestone 2)

| WP | Scope | Proof |
|---|---|---|
| 2.1 | `character2d` schema with optional `tint`, `info.json` loader (optional `facing`, `groundY`, `seatY`, `tint`), sprite timeline builder, action sequencing rules (spec 9.1) | unit tests on action to video-time mapping including loops and exits; a vendor-shaped `info.json` without the optional fields loads |
| 2.2 | Renderer element: video seek into action ranges, crop, mirror, bottom anchoring on `groundY` in character slots, tint through the mask video when present | golden frames at action boundaries; no seam frame at a loop wrap; one golden with tint, one without a mask |
| 2.3 | `character_add` tool (with `tint`), `assets://characters` resource, character edits through `element_edit` | tool-contract tests |
| 2.4 | `scripts/blender/setup_scene.py` (camera, ground line, lights, AgX, transparent film, 30 fps, beauty and mask view layers), `scripts/blender/export_character.py`, pre-filled `actions.yaml` template, `scripts/pack-character.ts` (PNG sequence to VP9 alpha + mask + `info.json`) with a validation pass (home pose at every action's start and end, ground-line jumps, file sizes); CRF and mask packing (separate file or side by side) measured into `docs/04` | a test character packaged from a tiny synthetic PNG sequence, with a mask, and the validation pass catches a planted seam |
| 2.5 | Nikki integrated; CreateStudio alpha export dropped into `media/` renders through the same element; the renderer decodes the smallest of `high`, `mid`, `low` that is at least the drawn size, with crops scaled to the chosen file (added 2026-10-31 from the WP 2.4 measurement: 2160 px decode is four times the 1080 px cost) | Stage 2 gate in the roadmap; a 1080p render of Nikki with her mask decodes `mid` and its per-frame cost is recorded in `docs/04` |

**WP 2.1 done 2026-10-31.** `scene-schema/src/character.ts`: `CharacterInfo` zod schema and `parseCharacterInfo` (field-named messages), `buildSpriteTimeline` (intro once, whole loops, exit only when the next action differs, same action twice keeps looping, last action fills to the element end, overrun cut and marked), `spriteFrameAt` (floor to the character's frame grid, mid-frame seek time) and `onePassDuration`. `character2d` elements take `tint`; `Asset.meta` carries the `info.json` fields; scene validation checks action names against the asset's map with a nearest-name message; `resolveScene` gives a character element one pass as its auto duration and attaches `sprite` and the resolved `tint` (only when the asset has a mask). A numeric action duration snaps to the nearest whole loop count so every cut between actions is on a loop boundary; the actual span is reported per action. Proof: `test/character.test.ts`, 19 tests, including the loop wrap mapping to the loop's first frame and both fixture `info.json` shapes (`fixtures/characters/vendor-shaped`, `nikki-shaped`) loading.

**WP 2.2 done 2026-10-31.** `packages/renderer/src/elements/character.ts`: the `character2d` element draws through an offscreen canvas at the drawn size: `spriteFrameAt` picks the source frame, the beauty video (and the mask video when the element has a resolved tint) seek to the same mid-frame time, the action's crop is drawn, the tint colour is multiplied in through the mask's alpha, and Fabric draws the canvas flipped for a mirrored character. Resolver (spec 07 updated): `ResolvedElement.mirror` from `facing` and the slot, flipped by the element's `mirror`; a bottom-anchored character's box shifts down so `groundY` lands on the frame bottom. Synthetic test character in `scripts/fixture-character.mjs` (three actions, body colour per action, white jacket, nose, ground line, frame number as bit boxes) with its mask and `info.json`. Proof: `packages/render-host/test/character.browser.test.ts`, 13 tests: goldens `fixtures/golden/character-t{1,2_5,3_5,4,5_5}.png` at the action boundaries; the frame on screen read back from the bit boxes is the one the timeline names at every boundary; at the talk loop wrap the frames are 164, 135, 136 (no seam frame; a backward seek lands right too); the wave crop blanks the bit boxes; the jacket is brand blue through the mask on the left and white on the plain asset on the right; the left character's feet sit on the slot bottom and the plain one's source bottom does; the mirrored character's nose is on its other side. Seek cost with and without the mask recorded in `docs/04`.

**WP 2.3 done 2026-10-31.** `packages/mcp-server/src/characters.ts`: the catalogue reader (folders under `packages/assets/characters`, `info.json` through the WP 2.1 loader, best video `high` then `mid` then `low`, the tint mask checked when declared, problems listed as `errors`). `character_add` (`tools/character_add.ts` and `.md`): a project character or a catalogue name (asset added on first use), slot with synonyms, actions as names or `{name, duration}`, mirror, lipsync, tint, timeline; errors under the tool's own fields with the nearest character, action or slot. `media_import` takes a character folder into `media/<id>/` and builds the `character2d` asset from `info.json` plus the probe. `assets://characters` resource; element summaries carry `character: {asset, actions, mirror, tint}`; `element_edit` examples for actions, tint and the right slot; a Characters section in the style guide. Spec 07 (6.1, 6.2, section 4) updated. The shared fixture project now holds the synthetic character in its outro and a catalogue beside it. Proof: `packages/mcp-server/test/contract.test.ts` (every description example of `character_add` and the new `element_edit` examples executes; the malformed call names the nearest character; a catalogue character is added once and mirrored in the right slot; a wrong action, slot, asset kind and tint colour are each answered under their field with nothing written; patches of actions, tint and mirror report the placed actions; `assets://characters` lists the fixture catalogue), `characters.test.ts` (folder reading, video choice, mask check, meta), and the folder-import example in `tools.browser.test.ts` (ffprobe).

**WP 2.4 done 2026-10-31.** `scripts/blender/`: `actions.yaml` (the brief's 13 actions pre-filled as Blender frame ranges, 37 s in all), `setup_scene.py` (camera, ground line at row 2074, lights, AgX, transparent film, 30 fps, `ORATO_root` turned 35 degrees, `Tint` collection, action markers), `export_character.py` (a beauty and a mask PNG sequence per action; the mask pass swaps in white emission on `Tint` and holdouts elsewhere and restores everything), and `actions_file.py` (the YAML subset Blender's Python reads without PyYAML). `scripts/pack-character.ts`: field-named checks of `actions.yaml`, exact frame lists, the validation pass (home pose at every action's ends as a share of the character's area, feet on the ground line at the ends, loop wrap, foot jumps between frames), VP9 alpha at high, mid and low plus masks, `info.json` checked by the WP 2.1 loader, thumbnail, LICENSE, `pack-report.json` with file sizes. Spec 9.1 records the pipeline; the beauty and mask *view layers* became two render passes (a per-layer material swap needs the compositor, whose API changed in Blender 5). The Blender scripts are checked by compiling them, by their `--plan` modes and by the YAML reader against a full parser; on 2026-11-01 Blender 5.2.3 LTS was installed and the chain ran end to end on a stand-in figure (setup, a two-action export at 540 px, a clean pack). That run changed the template's `groundY` to `auto` (the packer measures the feet; the camera's line sits 8 px above feet that reach toward the camera) and made `--size` scale `groundY` and `seatY`. Proof: `scripts/pack-character.test.ts` (11 unit tests: the template, field-named errors, the frame-to-seconds plan, a clean source silent, a planted seam an error at frame 242, a planted foot jump two warnings, a planted loop jump a warning, a missing frame named, the Blender scripts' plan modes) and `fixtures/e2e/pack-character.e2e.test.ts` (6 tests: the synthetic character with its mask packed to the full folder, every WebM VP9 with alpha at 540, 270 and 136 px with all 108 frames, the seam source refused with nothing encoded, and the packed character played through the `character2d` element with the right action on screen and the jacket tinted through the packed mask). CRF, keyframe interval and mask cost measured at 2160 and 1080 in `docs/04` (`scripts/measure-character.ts`): CRF 24 and a 1 s keyframe interval stay; the mask stays a separate file; decoding at the output size is the lever and moved into WP 2.5.

**WP 2.5 in progress (2026-11-01).** Done: the character file by output size. `Asset.meta.variants` (spec 3.1, 9.1) lists the sizes of a character's video; the catalogue reader and the folder import fill it from `high`, `mid`, `low` with their masks; `pickCharacterFile` in the resolver chooses the smallest at least the drawn width (`ResolvedElement.characterFile`); the page loads it and scales crops from `info.json` pixels to it. Character meta keeps `info.json`'s size whatever file was probed. Proof so far: unit tests for the rule and the resolver (mid at 1080p, low for a 480p draft, high at 4K) and for folder sizes (a size without its mask left out); `fixtures/e2e/pack-character.e2e.test.ts` loads only `mid.webm` and `mid.mask.webm` for a 168 px character and draws a crop correctly at that size; a 1080p render of the 2160 px synthetic character with its mask costs 67.7 ms per frame by the automatic choice against 250.7 ms for the full file (`docs/04`). Decided 2026-11-01: `packages/assets/characters/nikki/` stays in `.gitignore` while she is re-packed and is committed once, final, at the gate, in plain git (no LFS). Done 2026-11-02: the CreateStudio alpha export, made by script over the app's debug port with the owner's licence (`docs/discovery-4.0/gate-clip/`): Jack (free 2D character), 1080 square, Idle 4 s, Wave 3 s, Talking 8 s (its full length; CreateStudio refuses shorter), Pointing 4 s, 19 s of VP9 with alpha. It lives with a hand-written `info.json` in `art/createstudio/jack/` (ignored by git, never shipped, D8) and already plays through the `character2d` element: the four actions land at 0, 4, 7 and 15 s, and a 19 s draft rendered. Open: Nikki's renders (art track) and the Stage 2 gate.

**Decided 2026-11-07 (D16):** characters come in two looks through the one engine; Nikki's first delivery is the flat 2D look, drawn and animated by script in the repo, so the gate now waits on the puppet track below rather than on Blender. The soft-3D brief is kept for `nikki-3d` in Stage 2b. The stand-in `art/nikki/nikki.blend` from the 2026-11-01 Blender run moves to `art/nikki-3d/` when 2b opens.

| WP | Scope | Proof |
|---|---|---|
| 2.6 | Puppet renderer `scripts/puppet/` (spec 9.1): SVG part model with pivots, nesting, shapes and tint marks; key interpolation with easing; shape steps; spring follow-through; beauty and mask passes; `--size`, `--only`, `--still`; `@resvg/resvg-js` as a dev dependency | unit tests on interpolation, the home pose at every action's ends and the mask pass; a synthetic three-part puppet renders goldens; its output packs clean through `pack-character.ts` in an e2e test |
| 2.7 | Nikki's design: `art/nikki/puppet.svg` drawn from the brief, reviewed on the desk as stills (home pose in the three candidate flat styles, expression sheet with every mouth and eye shape, the jacket tinted denim blue and once in another brand colour, the mirrored view) and revised until approved | the approved stills in `docs/acceptance/nikki/`; the mask still is white on the jacket only |
| 2.8 | `idle` and `talk` keyed, rendered, packed, tried in a scene; CRF chosen by eye on the face and jacket at 20, 24 and 28 with the packer's MB per minute, recorded in `docs/04` | a 10 s scene with Nikki idle then talking renders with no seam at the loop wrap; the figures in `docs/04` |
| 2.9 | `wave` and `point`; the Stage 2 gate (`docs/05`): the 15 s video, the right-slot edit, the CreateStudio export, `mid` at 1080p with its per-frame cost in `docs/04`; `packages/assets/characters/nikki/` committed once | the gate list checked line by line; the commit |
| 2.10 | The other nine actions, one re-pack each; can run beside Stage 3 | each action in a short scene, the packer's report clean |
| 2b | `nikki-3d` after the gate, beside Stages 3 and 4: concept prompts from the approved 2D design, an image-to-3D mesh, Mixamo auto-rig and base motions, Blender scripts to import, put the jacket in `Tint`, retarget the 13 actions and export; the existing packer; LICENSE lists every service's terms | the gate video again from the 3D files; per-frame cost at 1080p in `docs/04` |

2.6 and 2.7 start together (the renderer is built on a synthetic puppet while the design is reviewed); 2.8 and 2.9 need both; the gate closes at 2.9.

**WP 2.6 done 2026-11-07.** `scripts/puppet/`: `puppet-svg.ts` (the part model read from `puppet.svg`: `part:` groups with pivots, nesting, `data-tint`, `shape:` groups with the first as default; refusals name the part for a missing pivot, a transform on or over a part, a `style` attribute or a shape outside its part; `poseSvg` injects the transform about the pivot on each part's open tag, hides the shapes not chosen, and for the mask layer puts an opaque black rect first and rewrites every fill and stroke to white inside tint parts and black elsewhere; `worldPivot` for the springs), `keys.ts` (`actions.puppet.yaml` schema with field-named errors, easing, tracks per part and channel with the home pose keyed at both ends and a non-home key there refused, shape steps with the default forced at the last frame, damped springs with an envelope that is zero at both ends), `render-puppet.ts` (`renderPuppet`, `--out`, `--size` with `actions.yaml` scaled beside the renders as the Blender exporter does, `--only`, `--still action:frame`, `--mirror`, `--check`) and `fixture-puppet.ts` (the synthetic puppet: a tinted jacket, an arm with a nested hand, eye and mouth shapes, a nose, a curl on a spring; idle, wave and talk). `@resvg/resvg-js` is the rasteriser, with the system font scan off. Proof: `scripts/puppet/render-puppet.test.ts` (16 unit tests: parsing and refusals, posing, nested pivots, easing, home pose at the ends, nearest names, shape steps, the spring, goldens `fixtures/golden/puppet-{home,wave-117,talk-220-mask}.png`, every action's first and last frame byte-equal to the home pose, the mask white on the jacket only and cut by the hand, the mirrored nose, a scaled render with its scaled `actions.yaml`) and `fixtures/e2e/puppet.e2e.test.ts` (the puppet rendered and packed by `pack-character.ts` with a silent validation pass, three sizes with masks, `info.json` loading with the measured `groundY`). Found on the way: the packer's loop-wrap check caught the fixture's talk loop ending on a different mouth shape than it starts on, so the keys now close the loop; the same check will guard Nikki's. Rasterise cost per size in `docs/04`.

## Stage 3: Captions

| WP | Scope | Proof |
|---|---|---|
| 3.1 | `scripts/stt.py` (faster-whisper, word timestamps) with whisper.cpp alternative; normalised words JSON | words JSON for a fixture clip within one frame of a hand-checked reference |
| 3.2 | `captions` schema, sentence splitting rules, 12 style presets | unit tests on splitting; contact sheet of all 12 styles in three aspects passes the linter |
| 3.3 | Renderer captions element with per-word highlight and animations; `captions_generate` tool; per-sentence edits | golden frames; tool-contract tests |

## Stage 4: Voice + lip-sync

| WP | Scope | Proof |
|---|---|---|
| 4.1 | Provider interface; edge-tts provider; `voice_generate` tool; `assets://voices` resource; `match <audioId>` timing | a generated voice asset with probed duration; an element timed `match vo1` ends with it |
| 4.2 | OpenAI and ElevenLabs providers behind the same interface, keys from env | provider switch changes nothing in `scene.json` |
| 4.3 | Amplitude curve extraction (spec 9.3) and 2D talk/idle gating; curve stored as `<id>.mouth.json` | the mouth moves only during speech in a scripted check against the curve |

## Stage 5: Presets + templates

| WP | Scope | Proof |
|---|---|---|
| 5.1 | Extended animation library and loop set; `presets://*` complete | every preset has a golden frame |
| 5.2 | Style JSON, colour tokens and type scale resolved at render; `styles://list`; `project_settings.style` | one scene rendered under two styles differs only in palette and type |
| 5.3 | Template format (zipped scene folder + `template.json`), `template_apply`, six starter templates | six-scene video from templates only passes the linter |

## Stage 6: Packaging + hardening

| WP | Scope | Proof |
|---|---|---|
| 6.1 | `npx`-able package, one-line config for Claude Code and Claude Desktop, optional HTTP transport | fresh machine install following README only |
| 6.2 | First-run doctor: Chrome, ffmpeg, GPU, rung; actionable messages | run on a machine without NVIDIA; output recorded |
| 6.3 | Render cache (stems, unchanged frame ranges), generated tool reference docs | second render of an unchanged scene is near-instant |

## Stage 7: Optional
Opened only when a real video needs it: 3D GLB characters (three.js `AnimationMixer`, morph targets), GPU particles, shader effects, camera keyframes, read-only viewer.

---

## 4. First session after approval (order revised 2026-10-29, D14)

0. Node 26 LTS on the dev laptop (done 2026-10-29).
1. WP 0.1 bootstrap, branch `wp-0.1-bootstrap`, with the pitfalls listed under it.
2. WP 0.3 and 0.4 together, ending with the probe and the three rung demos. They need no schema (the 0.3 page draws a rectangle) and carry Stage 0's risk.
3. WP 0.5: numbers into `04-decisions` while 0.4 is fresh; Stage 0 gate reviewed with you.
4. WP 0.2 schema with fixtures. Pure TypeScript and low risk; Stage 1 is its first consumer, so it lands just before Stage 1 opens.

Branches are named `wp-<n>-<slug>`, squash-merged locally to `main` with the proof output in the commit body; nothing is pushed unless asked.

### Risks to watch in Stage 0

| Risk | Where it shows | Fallback already planned |
|---|---|---|
| Headless Chrome gets SwiftShader, not the GTX 1650 Ti | `probe.json` GPU string, WP 0.4 | headed window off-screen (D6); M1 needs no WebGL anyway |
| Hardware WebCodecs `VideoEncoder` unavailable headless | rung 1 demo | rung 2 (software WebCodecs) or rung 3 (RGBA to `h264_nvenc`, measured at 3.85x real time) |
| 7 GB RAM with Chrome, vitest and ffmpeg at once | browser and e2e tests | one render job at a time; browser and e2e tests run serially |
| `ffmpeg-static` binary missing after install | WP 0.1 clone proof | `onlyBuiltDependencies`; system ffmpeg on PATH is preferred anyway |
