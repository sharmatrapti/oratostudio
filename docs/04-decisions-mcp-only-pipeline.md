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
3. Raw RGBA frames from the page over a localhost WebSocket to Node, piped to ffmpeg `h264_nvenc` (GTX 1650 Ti) or `libx264`. About 250 MB/s at 1080p30, fine on localhost. On this rung the browser only draws; ffmpeg does the encode.

Software WebGL (SwiftShader) is a speed cost, not a blocker: milestone 1 (text, images, audio, animations) does not need WebGL; only transitions, shader effects and 3D do.

## D7. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript, Node 22, pnpm workspace | Fabric, GSAP, three and the MCP SDK are all JS; one language end to end |
| Scene schema | zod, exported to JSON Schema | same schema validates `scene.json` and defines tool inputs |
| MCP server | `@modelcontextprotocol/sdk`, stdio transport | one config line in Claude Code / Desktop; HTTP transport later if hosted |
| Render page | Fabric.js 6 + GSAP 3 + lottie-web + gl-transitions + three.js, Vite bundle, single HTML | the vendor's proven combination |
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

## D14. Stage 0 order and dev toolchain

**Decision (2026-10-29):** The implementation plan is approved with two changes.

1. **Risk first.** Stage 0 runs WP 0.1, then WP 0.3 and 0.4, then WP 0.5, then WP 0.2. The throwaway renderer and the render host do not need the schema, and they carry the risk (headless Chrome GPU, in-page WebCodecs, the raw-frame channel). The schema is pure TypeScript with unit tests and is first needed by Stage 1, so it lands just before Stage 1 opens.
2. **Node 26 LTS for development.** Vite 7, which current Vitest pulls in, needs Node 20.19 or newer; the laptop had 20.16. Upgrading removes the need to pin Vite 6. Published runtime packages keep `engines: ">=20"`; the workspace pins 26 in `.nvmrc`. *Changed 2026-10-29:* this first said Node 22 (the version D7 named); the unpinned `winget install OpenJS.NodeJS.LTS` installed 26.13.0, the current LTS, in place of 20.16, and 26 was kept for its longer support window.

**Why:** a failed rung or a SwiftShader-only headless Chrome changes Stage 1 work; a schema detail does not. Finding the former a few days earlier is worth more than finishing the schema first.

## Milestone 1 acceptance

- `render_probe` on the dev laptop reports a real GPU renderer and hardware H.264 encode; a 10 s 1080p30 render finishes faster than real time. If a rung of the ladder fails, the probe names it and the measured time is recorded here, not assumed.
- Ten natural-language edits ("make the title bigger", "put the character on the right", "caption at the bottom", ...) each resolve in one tool call with no pixel numbers, and `layout_report` shows zero overlaps afterwards.
- Doc 01's M0 test video renders end to end through the MCP server.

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

## Open points

None as of 2026-10-29. Next: WP 0.1 (Node 26.13.0 installed 2026-10-29). Nikki's design brief when Stage 2 opens.
