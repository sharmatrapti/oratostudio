# Oratostudio

Oratostudio (Orato: Latin "I speak") is an MCP server plus a renderer that turns prompts into finished animated videos. There is no visual editor: you say the scene, Claude writes it, the server lays it out, previews it and renders an MP4.

Status: Stage 0 (foundation) complete on 2026-10-29: headless Chrome renders on the real GPU, the encode ladder produces 10 s of 1080p30 in under 3 s, and the scene schema with slot tables and resolver is in. Stage 1 has started: WP 1.0 (same day) gives an MCP server with `project_open`, `element_add`, `render_video` and `render_probe`, and a Fabric 7 text element; WP 1.1 adds image, shape and video elements (alpha WebM included) with golden frames and a frame-accurate video test; WP 1.2 adds the animation presets (in, out, loop, the `-back -bounce -elastic` variants, split text by word or letter) compiled to GSAP, with golden sheets of every preset; WP 1.3 adds scene transitions (crosszoom, crossfade and wipes on WebGL, cut and fade in 2D, automatic 2D fallback on software WebGL); WP 1.4 adds text fitting measured by the page, relative layout ops, the layout linter and a guides overlay; WP 1.5 mixes audio (voice, music, sound effects, video sound) into renders, loudness-normalised on final; WP 1.6 completes the M1 tool set (14 tools: project, scenes, elements, media import, layout report, frame and contact-sheet previews, video, probe, undo and redo) and 8 resources including a generated style guide; WP 1.7 makes previews fast (a warm frame in about 30 ms, a 12-frame contact sheet in about 0.2 s); WP 1.8 checks the Milestone 1 acceptance by script: the M0 video through the server and the ten edits with zero layout issues. Next: the manual acceptance run in Claude Code (`docs/acceptance/m1/`), then Stage 2 (characters). See `docs/08-implementation-plan.md` and the measurements in `docs/04-decisions-mcp-only-pipeline.md`.

## Quickstart: your first video

Needs Node 20.19 or newer, pnpm 10, Google Chrome and ffmpeg (see Development below).

```
git clone <this repo> oratostudio && cd oratostudio
pnpm install && pnpm build
claude            # approve the oratostudio MCP server when asked
```

Then ask, one line at a time:

1. "Start a new video called Launch in videos/launch."
2. "Add a title saying Hello world in the centre and a subtitle under it saying Made with words."
3. "Show me the frame at 1 second." The PNG appears in the chat.
4. "Make the title come in word by word from the top, and use the brand colour for it."
5. "Show me a contact sheet." Then: "Render the final video."

The MP4 lands in `videos/launch/renders/`. For sound or pictures, say "import ~/Music/track.mp3 as the music" or "use logo.png as a logo in the top left". A wrong word comes back with the nearest valid one; `style://guide` lists them all.

## Use it from Claude Code

`.mcp.json` at the repo root registers the server as `oratostudio`, so Claude Code opened in this folder can call it after a build:

```
pnpm install && pnpm build
claude            # approve the project MCP server when asked
```

Then, in the session: "open a project at fixtures/out/slice, add a title saying Hello in title-center, show me the frame at 1 second, then render a draft". Claude calls `project_open`, `element_add`, `render_frame` and `render_video`; the PNG preview appears in the chat and the MP4 lands under `fixtures/out/slice/renders/`. "Undo that" goes through `history`; `style://guide` lists every word the tools accept. Words are the interface (slots, roles, size words, colour tokens, timing words); every mistake comes back with the field and the nearest valid value.

Try the render host:

```
pnpm build
pnpm --filter @oratostudio/render-host probe                  # GPU, WebCodecs, NVENC -> fixtures/out/probe.json
pnpm --filter @oratostudio/render-host demo --rung 1 --seconds 5   # MP4 at fixtures/out/demo-rung1.mp4
```

## Development

Requirements: Node 26 LTS (`.nvmrc`; 20.19 or newer works at runtime), pnpm 10, Google Chrome installed (Playwright uses it through `channel: 'chrome'`; nothing is downloaded), ffmpeg and ffprobe on PATH (a static fallback is bundled for machines without them). Python 3.9+ with `edge-tts` is only needed to regenerate fixture media.

```
pnpm install
pnpm build          # tsup for the Node packages, Vite single-file for the renderer
pnpm test           # unit tests (no browser)
pnpm test:browser   # tests that need Chrome
pnpm test:e2e       # tests that need Chrome and ffmpeg
pnpm lint           # eslint + prettier
pnpm typecheck
```

## Layout

```
packages/
  scene-schema/   zod schema, vocabulary, slot tables, resolvers
  renderer/       browser bundle (Vite, one HTML file): scene -> canvas at time t
  render-host/    Playwright launch, probe, asset server, encode ladder, ffmpeg audio
  mcp-server/     MCP tools, resources, project folder I/O, history
  assets/         fonts (Inter, OFL), presets, characters, templates, styles
fixtures/         sample media, scenes and golden frames for tests
scripts/          fixture generation, character packaging
docs/             vision, research, decisions, roadmap, requirements, spec, plan
```

## Read the docs in order

1. `docs/01-ai-video-pipeline-vision.md` - original vision and discovery
2. `docs/02-createstudio-capabilities.md` - research on CreateStudio
3. `docs/03-createstudio-internals-and-own-pipeline.md` - how the reference app works, what we build ourselves
4. `docs/04-decisions-mcp-only-pipeline.md` - the decision log (binding)
5. `docs/05-roadmap.md` - stages and milestones
6. `docs/06-product-requirements.md` - what it must do
7. `docs/07-technical-spec.md` - how it is built
8. `docs/08-implementation-plan.md` - work packages in order
