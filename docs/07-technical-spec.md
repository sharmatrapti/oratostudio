# Technical specification: Oratostudio

**Status:** draft for discussion, 2026-10-27. Binding decisions are in `04-decisions-mcp-only-pipeline.md`; requirements (FR-n) in `06-product-requirements.md`; stages in `05-roadmap.md`. Sections marked **proposed** are concrete proposals for the open points and need confirmation before the stage that uses them starts. This document is updated at the start of every stage.

---

## 1. System overview

```mermaid
flowchart LR
  U[User] -- prompt --> C[Claude in MCP client<br/>Claude Code / Desktop]
  C -- MCP stdio tools + resources --> S[mcp-server<br/>Node 20+, TypeScript]
  S -- validate --> SC[scene-schema<br/>zod]
  S -- read/write --> P[(Project folder<br/>scene.json · media/ · renders/ · history/)]
  S -- render job --> H[render-host<br/>Playwright + full Chrome]
  H -- serves --> A[local asset server<br/>127.0.0.1 random port]
  H -- page.evaluate / WebSocket --> R[renderer page<br/>Fabric.js 7 · GSAP 3 · lottie · gl-transitions · three]
  R -- H.264 chunks or RGBA --> H
  H -- audio graph + mux --> F[ffmpeg<br/>system, else bundled]
  F --> P
  S -- PNG image content --> C
```

Three processes at most: the MCP server (one Node process, spawned by the client), one Chrome instance it owns (kept warm between calls), and ffmpeg child processes per render.

Principles (from `04-decisions`):
- The server holds no model. It validates, patches, lays out, renders. Claude in the client is the author.
- Every mutation is a patch to `scene.json` followed by a history snapshot.
- Words are first-class values: sizes, slots, timings, presets, colour tokens.
- The renderer page is a pure function of (`scene.json`, assets, `t`).

## 2. Repository layout

```
oratostudio/
  docs/                         this folder
  packages/
    scene-schema/               zod schema, JSON Schema export, vocabulary, slot tables, resolvers
    renderer/                   browser bundle (Vite, single HTML): scene -> canvas at time t
    render-host/                Playwright launch, probe, asset server, encode ladder, ffmpeg audio graph
    mcp-server/                 tools, resources, project folder I/O, history
    assets/                     characters/, fonts/, presets/, templates/, styles/ with LICENSE files
  fixtures/                     sample projects and golden frames for tests
  scripts/                      Blender export, character packaging, dev-only CDP scripts moved from docs/discovery-4.0 when needed
  package.json  pnpm-workspace.yaml  tsconfig.base.json  vitest.config.ts
```

Published package names carry the scope: `@oratostudio/scene-schema`, `@oratostudio/renderer`, `@oratostudio/render-host`, `@oratostudio/mcp-server`. Package dependencies flow one way: `mcp-server -> render-host -> renderer` (bundle output only) and everyone `-> scene-schema`. `assets` is data.

Tooling: TypeScript 5 strict, Node 20 or newer at runtime (`engines: ">=20"`), Node 26 LTS for development (`.nvmrc`; Vite 7 needs 20.19 or newer, D14), pnpm with `onlyBuiltDependencies` listing `ffmpeg-static`, `ffprobe-static` and `esbuild` (pnpm 10 skips dependency install scripts otherwise), `.gitattributes` with LF text and binary media, vitest, tsup for Node packages, Vite with `vite-plugin-singlefile` for the renderer bundle, eslint + prettier, zod 3 (pinned `zod@3`; npm's default is now 4), `@modelcontextprotocol/sdk`, `playwright` (with `channel: 'chrome'`), system ffmpeg and ffprobe from PATH with `ffmpeg-static` + `ffprobe-static` as the fallback, `mp4-muxer`, `webm-muxer`, `pixelmatch` + `pngjs` for golden tests, `ws` for the raw-frame channel.

Versions pinned in WP 0.1 (2026-10-29), checked against the registry that day:

| Package | Pinned | Why this and not latest |
|---|---|---|
| typescript | `~5.9.3` | 7.0 (the Go compiler) is latest, but `typescript-eslint` 8.72 accepts `<6.1`. Move to 6 or 7 in a housekeeping WP once lint supports it. |
| vite | `^8.3.5` | Latest. The plan said 7; `vite-plugin-singlefile` 2.3.4 accepts `^8`. Engines `^20.19 || >=22.12`. |
| vitest | `^5.0.5` | Latest. Engines `^22.12 || ^24 || >=26`: Node 20 is excluded entirely, which confirms D14. Vitest `test.projects` selects `unit`, `browser`, `e2e` by file pattern. |
| tsup | `^9.0.0` | Latest. Engines `^22.18 || ^24.11 || >=26`. |
| eslint | `^10.13.0` | Flat config only; `typescript-eslint` `^8.72.1`, `eslint-config-prettier` `^10`. |
| prettier | `^3.9.10` | Markdown is excluded (`*.md` in `.prettierignore`); docs are hand-formatted prose and tables. |
| ffmpeg-static, ffprobe-static | `^5.3.0`, `^3.1.0` | Fallback only; `findFfmpeg()` prefers PATH. `ffmpeg-static` has an install script, `ffprobe-static` ships its binaries in the tarball. |
| fabric | `7.4.0` | D15 (WP 1.0): the 7.0 breaking changes do not touch a `StaticCanvas`; objects set `originX`/`originY` explicitly. 6.9.1 was the last 6. |
| gl-transitions | `1.43.0` | WP 1.3: the collection's 67 MIT shaders as one 86 KB JSON, inlined into the page; only the entries named in `packages/assets/presets/transitions.json` are compiled. |
| playwright, mp4-muxer, webm-muxer, ws | not yet | Added in WP 0.4 (1.64.1, 5.2.2, 5.1.4, 8.22.0 today). |
| zod, @modelcontextprotocol/sdk | `^3.25.76`, `1.32.2` | WP 0.2 and WP 1.0. The SDK accepts zod 3 or 4; the workspace stays on 3. |

Test selection: vitest `test.projects` in `vitest.config.ts` defines three projects by file pattern: `unit` (`*.test.ts`, no browser), `browser` (`*.browser.test.ts`, needs Chrome), `e2e` (`*.e2e.test.ts`, needs Chrome and ffmpeg). `pnpm test` runs `unit`; `pnpm test:browser` and `pnpm test:e2e` run the others where the tools exist.

## 3. Scene schema (`packages/scene-schema`)

One zod schema is the single source of truth. It is exported three ways: TypeScript types, JSON Schema (for the MCP tool input schemas and for documentation), and the vocabulary tables (for error messages and the style resource).

### 3.1 Top level

```ts
Scene = {
  version: 1,
  settings: {
    width: number, height: number,          // derived from aspect unless explicit
    aspect: '16:9' | '9:16' | '1:1' | 'custom',
    fps: 30,                                 // fixed per project
    background: Color,
    transparent: boolean,                    // alpha WebM output when true
    palette: { brand, accent, fg, bg, muted: Color },   // M1: colour tokens resolve here; defaults set at project_open
    style?: StyleRef                         // Stage 5: a named style overrides palette, adds type scale, caption style, default transition
  },
  assets: Asset[],                           // everything under media/ or packages/assets that the scene references
  scenes: SceneSection[],                    // ordered sections; each has its own local timeline
  audio: AudioElement[],                     // project-wide audio (voice, music) on the global timeline
  captions?: CaptionsElement                 // Stage 3
}

Asset = { id, kind: 'image'|'video'|'audio'|'font'|'character2d'|'lottie', src, meta: { duration?, width?, height?, hasAlpha?, hasAudio?, fps?, actions?, facing?, groundY?, seatY?, tint?, variants?: [{src, width, height}] } }   // the character fields are info.json copied in at import (9.1); variants are the sizes of its video (WP 2.5)

SceneSection = {
  id, name?, duration: number | 'auto',      // 'auto' = last element end
  background?: Color,
  transitionIn?: Transition,                 // between previous scene and this one
  elements: Element[]                        // z-order = array order
}

Transition = { name: TransitionName, duration: number }
```

The global time of an element is `sceneStart + element.timeline.start`. Scene starts are the running sum of durations minus overlapping transition durations. Resolution of `'auto'`, relative timings and slots happens in a pure `resolveScene(scene): ResolvedScene` function used by both the server (for `layout_report`) and the renderer page, so both see the same numbers. Relative timings form a dependency graph; a cycle (`t1 after t2`, `t2 after t1`) or a reference to an unknown id is a validation error naming both ids.

Audio has two homes, by one rule (both are mixed; `ResolvedScene.audio` lists them together since WP 1.5): project-level `audio[]` is for tracks that span scenes (voice-over, music) and is timed on the global timeline; a `type: 'audio'` element inside a scene is for sound tied to that scene (a sting, a sound effect) and is timed relative to the scene, so it moves with the scene when scenes are reordered. `match <audioId>` may reference either.

### 3.2 Elements

Common fields:

```ts
ElementBase = {
  id: string,                                // short, stable, human-readable: t1, logo, c1
  type: 'text'|'image'|'shape'|'video'|'audio'|'character2d'|'captions',
  timeline: { start: Timing, duration?: Timing | 'until end' },
  placement: Placement,
  opacity?: number,
  animations?: Animation[],
  effects?: Effect[]                         // Stage 7
}

Placement =
  | { slot: SlotName, align?: Align, fit?: 'cover'|'contain', nudge?: {x?: Pct, y?: Pct}, scale?: number,
      alignTo?: {to: id | 'frame', side: 'left'|'right'|'top'|'bottom'|'center'|'middle'},   // WP 1.4
      stack?: {with: id[], gap: Pct} }
  | { x: Px|Pct, y: Px|Pct, width?: Px|Pct, height?: Px|Pct, anchor?: Anchor, angle?: number }   // escape hatch

Timing = number | `after ${id}` | `after ${id} +${n}` | `with ${id}` | `with ${id} +${n}` | `match ${audioId}`
```

Per type:

| Type | Fields | Notes |
|---|---|---|
| `text` | `text`, `role: 'title'|'subtitle'|'body'|'caption'|'label'`, `size?: SizeWord|number`, `font?`, `weight?`, `color?: Color`, `alignText?`, `lineHeight?`, `maxLines?`, `background?: {color, padding, radius}` | role sets defaults from the type scale; size words step from the role's base. `background` with `padding` or `radius` (px at 1080p) is one panel behind the whole text: the element's box is the panel and the words wrap inside the padding; with neither, the colour is painted line by line (WP 2.13) |
| `image` | `asset`, `fit`, `radius?`, `shadow?` | |
| `shape` | `shape: 'rect'|'rounded'`, `fill`, `stroke?`, `radius?` | M1: rect and rounded only (D12); `circle` and `line` are added when a real video needs them |
| `video` | `asset`, `trim?: {start, end}`, `loop?`, `volume?`, `fit` | alpha WebM supported when `asset.meta.hasAlpha` |
| `audio` | `asset`, `trim?`, `volume?`, `fadeIn?`, `fadeOut?`, `speed?` | audio elements are never drawn |
| `character2d` | `asset`, `actions: [{name, duration?: number|'auto'}]`, `mirror?`, `lipsync?: audioId`, `tint?: colour token or hex` | Stage 2; `auto` = one pass of the action, loops fill the remaining time; `tint` defaults to `brand` and applies only when the asset has a tint mask (9.1); a character made facing one side is mirrored automatically in the other slot and `mirror: true` flips that result (WP 2.2) |
| `captions` | `source: audioId`, `style: CaptionStyleName`, `sentences: [{text, start, end, words: [{w, s, e}], emoji?}]`, `slot?` | Stage 3 |

### 3.3 Animations

Same model as doc 03 section 4, simplified:

```ts
Animation = {
  type: 'in' | 'out' | 'loop',
  preset: PresetName,                        // see vocabulary
  duration?: number,                         // default per preset
  ease?: GsapEase,
  delay?: number,
  split?: { by: 'word' | 'letter', stagger: number }   // text only
}
Preset = { name, type, duration, properties: [{ name, keyframes: [{ time: 0..1, value, ease? }] }] }
```

Presets live in `packages/assets/presets/*.json` and are compiled to GSAP tweens on the page. `$param` substitution (`$distance`, `$angle`) lets one preset serve `slide-left`, `slide-right`, etc.

**Settled in WP 1.2 (2026-10-29).**
- Files: `packages/assets/presets/animations/<type>-<name>.json`, one per vocabulary name (9 in, 9 out, 5 loop), validated by the `Preset` schema in `scene-schema/src/presets.ts` and inlined into the page by Vite. Fields: `name, type, description, duration, ease, params, properties[{name, keyframes[{time 0..1, value, ease?}]}]`; a value is a number or `$param` / `-$param` with its default in `params`. The assets tests enforce: an `in` ends at rest, an `out` starts at rest, a loop ends where it starts, every vocabulary name has its file.
- Channels: `opacity` (0..1, multiplied with the element's own), `x` and `y` (fractions of the frame width and height), `scale` and `rotate` (about the element's resting centre; the object keeps origin top-left and its corner is placed where the scaled, rotated box puts it), `blur` (px at 1080p, scaled with the frame, drawn through the 2D context's `filter` around the object's render).
- The `-back`, `-bounce`, `-elastic` suffixes are an ease substitution, not files: `back.out(1.7)`, `bounce.out`, `elastic.out(1, 0.5)` for `in`, the `.in` forms for `out`, applied to every channel except opacity (an overshooting fade clamps to full alpha and looks like no fade). Ease precedence: keyframe > the animation's `ease` > suffix > preset.
- Timing: `in` starts at the element's start plus `delay`; `out` ends at the element's end minus `delay`; `loop` runs from the element's start to its end with a finite repeat count (no infinite tweens, so `seek` stays deterministic). An animation that would start after the element's end is dropped.
- Composition: every animation owns one state object per drawn object and tweens only that (`fromTo` per keyframe pair, `immediateRender` and `lazy` off). At `seek(t)` the states of an element compose (opacity and scale multiply; x, y, rotate and blur add) and the result is applied relative to the object's resting pose captured at load. Two animations on the same channel therefore never fight.
- `split`: the first split on an element makes one Fabric text per word or letter at load, placed by the browser's own `measureText` of the graphemes before it (Fabric's per-glyph boxes, cached at 400 px and scaled, drift by a few percent at title sizes and would compress the words). Fragment k of n starts k x stagger later for `in` and `loop`; for `out` the last fragment ends at the element's end. Animations without `split` on a split element move all fragments together. Kerning across letter fragments is lost, as in the reference app. The Textbox itself is kept for geometry (`elements()` reports it, with `parts` = fragment count) and never drawn.
- Element `opacity` (3.2) is applied at load as the resting opacity.

### 3.4 Vocabulary (proposed)

| Field | Words | Numeric form |
|---|---|---|
| size | `xs s m l xl xxl`; relative `larger smaller` (one step) | px |
| position | slot names (section 5) | px or `%` |
| timing | `after id`, `with id`, `+n` offsets, `until end`, `match audioId` | seconds |
| colour | `brand accent fg bg muted white black` plus named CSS colours | hex |
| in presets | `fade slide-left slide-right slide-top slide-bottom scale-up scale-down rotate blur` each optionally `-back -bounce -elastic` | |
| out presets | same names | |
| loop presets | `pulse float bob swing blink` | |
| transitions | `cut fade crossfade wipe-left wipe-right wipe-up wipe-down crosszoom` plus any gl-transitions name when WebGL is on | |
| ease | GSAP names: `power1..4.in/out/inOut back elastic bounce expo sine linear` | |
| caption style (S3) | 12 names, to be defined with the style set | |

Every enum has a `nearest(word)` helper (Levenshtein on the enum plus a synonym table: `bottom -> lower-third`, `top right -> corner-tr`, `huge -> xxl`) used by error messages: `slot "bottom" unknown; did you mean "lower-third"?`.

## 4. Project folder

```
<project>/
  scene.json                 current scene
  project.json               { name, createdAt, schemaVersion, lastRender }
  media/                     imported files, named <id>.<ext>; probe results cached in media/index.json
    <id>/                    an imported character: info.json, its WebMs and mask, thumbnail, licence (WP 2.3)
  renders/
    draft-0001.mp4           drafts and finals numbered
    final-0001.mp4
    frames/                  previews, overwritten; contact sheets
    stems/                   audio stems per element (cache, keyed by asset + trim + volume + fades)
  history/
    0001.json                full scene snapshot after each mutating tool
    log.jsonl                { n, tool, args, summary, at }
```

Rules: `scene.json` is written atomically (write `.tmp`, rename). Snapshots are full copies (a scene is kilobytes). `history_undo` moves a cursor and rewrites `scene.json`; a mutation after undo truncates the redo tail. Media is referenced by relative path only, so a project folder is portable and zippable (which is also the template format, Stage 5).

## 5. Layout engine (`packages/scene-schema/layout`)

### 5.1 Model

- Safe area: 5% inset on all sides. Title-safe: 10%. The linter flags anything outside the safe area; titles outside title-safe get a warning.
- A slot is a box in percent of frame plus a default anchor and alignment. Placement with a slot resolves to a pixel box at render time (FR-5).
- Text in a slot: lay out at role size; if it overflows, step size down to the role's minimum, then wrap to `maxLines`; if it still overflows, report `textOverflow` (FR-9). Never clip silently.
- Image and video in a slot: `cover` (fill, crop) or `contain` (fit, letterbox inside slot), default `contain` except `full-bleed` which defaults to `cover`.
- Stack: `stack: { with: [ids], gap: Pct }` on a parent placement lays children top to bottom inside the slot; used for title + subtitle, bullet lists.
- Relative ops are applied to placement by `element_edit` and persist as `nudge`, `scale`, `align` fields (not as pixel rewrites), so re-layout on aspect change keeps the intent.
- Text fit has one source of truth: the renderer page's `measureText`, which lays the text out in the same Fabric `Textbox` the render uses and returns line count and box. The server never reimplements wrapping; it caches the page's measurements per (font, size, weight, width, text). Unit tests use a table-based mock; one `browser` test asserts the mock and the page agree on the fixture strings.

**Settled in WP 1.4 (2026-10-30).**
- Measurement: `renderer.measureText(specs)` lays each string out in a Fabric `Textbox` with the element's font, size, weight, line height and wrap width (`strokeWidth: 0`) and returns `{lines, width, height}`: lines from Fabric's wrap, width the widest `getLineWidth`, height Fabric's `fontSize x 1.13 x (lineHeight x (lines - 1) + 1)`. The host's `resolveWithPage` runs the synchronous resolver against a per-session cache; misses are answered by the mock for that pass, measured in one page round trip together with the rest of their shrink ladder, and the resolve repeats. `render_video` resolves this way.
- The mock (`tableMeasure`, `scene-schema/src/layout/fit.ts`) is Fabric 7's `_wrapLine` applied to `inter-metrics.json`: Inter advance widths at weights 100 to 900 and kerning pairs at 400, 500, 600 and 700, measured in the page by `scripts/gen-inter-metrics.mjs`. Words split on single spaces, tabs and CRs; kerning inside words; the wrap width is the larger of the box and the widest word. On every fixture string at every size the fitter tries, in all three aspects, it gives the page's line count (browser test).
- The fitter (`fitText`) tries the size, then 0.92 steps down to the role minimum (`fitLadder`), and reports `overflow` with `linesAllowed` (maxLines, or the lines that fit the frame height).
- A text's resolved box is its glyph block. The page places the Textbox (frame-wide, lines aligned by `textAlign`) so that block lands on the box, so `stack`, `alignTo` and `nudge` reach the render. Fabric's default 1 px stroke is set to 0 on text: it shifted glyphs half a pixel off the object box.
- `alignTo: {to, side}` lines one side (`left right top bottom`, `center` horizontal, `middle` vertical) up with the same side of another element of the same scene or of the 5% safe area (`to: 'frame'`). It applies after anchor and scale, before nudge.
- A stack is anchored as one block: after its last child is placed, parent and children move together so the whole block sits at the parent's vertical anchor in its frame (a centred title plus its stacked subtitle are centred together). A parent aligned vertically by `alignTo` keeps its y.
- Placement order inside a scene follows dependencies: a stack child after its parent and the sibling above it, an aligned element after the whole stack of its target. A cycle, an unknown id (with the nearest id) or a target in another scene is a `ResolveError`.
- Ops (`scene-schema/src/layout/ops.ts`), each returning a validated scene: `resize` (`larger`, `smaller`, a size word or px for text; for pictures, video and shapes the same steps 0.5 to 2 as `placement.scale`), `nudge` (adds percentages), `moveTo` (slot; drops pixels, nudge, alignTo, anchor), `alignTo`, `stack` (gap words `none small medium large` = 0, 2, 4, 8%; children take the parent's slot), and the generic `patchElement` (objects merge, `null` deletes), `addElement`, `removeElement` (also leaves stacks), `setSettings` (a new aspect drops an explicit width and height). `element_edit` and friends in WP 1.6 wrap these.
- Slot design rules (checked by a unit test on the slot JSON): every slot except `full-bleed` lies inside the 5% safe area; `title-top` and `title-center` lie inside the 10% title-safe area; `character-*` slots may run to the bottom edge (characters are bottom-anchored and cut off at the waist by design), so the linter does not report `outsideSafe` for the bottom side of a character element. In 9:16 the bottom 18% and right 14% are platform-UI zones (Reels, Shorts) and no slot except `full-bleed` and `character-*` enters them.
- Slot pairs guaranteed not to overlap (the ten-edit script and the journeys in the PRD rely on these): any corner with `title-top`; `title-top` with `split-*`, `character-*` and `lower-third`; `character-left` with `split-right` and the mirror; `title-center` with `lower-third`; `lower-third` with `caption` and with the bottom corners; `caption` with the bottom corners is exempt (below). Other pairs may overlap and the linter reports it.

### 5.2 Slot tables

Values are `x y w h` in percent of frame; `anchor` is where the content sits inside the slot when smaller than it. Revised 2026-10-27 so the design rules in 5.1 hold; to be tuned by eye with the overlay once `render_frame` exists (D12).

**16:9**

| Slot | x | y | w | h | anchor |
|---|---|---|---|---|---|
| title-top | 10 | 17 | 80 | 16 | top-center |
| title-center | 10 | 36 | 80 | 28 | center |
| lower-third | 6 | 70 | 52 | 12 | bottom-left |
| caption | 20 | 84 | 60 | 10 | bottom-center |
| corner-tl | 5 | 5 | 14 | 10 | top-left |
| corner-tr | 81 | 5 | 14 | 10 | top-right |
| corner-bl | 5 | 84 | 14 | 10 | bottom-left |
| corner-br | 81 | 84 | 14 | 10 | bottom-right |
| split-left | 6 | 35 | 42 | 48 | center |
| split-right | 52 | 35 | 42 | 48 | center |
| character-left | 5 | 35 | 35 | 65 | bottom-center |
| character-right | 60 | 35 | 35 | 65 | bottom-center |
| full-bleed | 0 | 0 | 100 | 100 | center |

Corners sit above `title-top` (y 5 to 15 against 17 and down), so a logo in any top corner never meets a title. `lower-third` (y 70 to 82) sits above `caption` (84 to 94). Characters start at y 35 so a title at the top clears them.

**9:16** (bottom 18% and right 14% are platform-UI zones for Reels and Shorts; only `full-bleed` and `character-*` enter them)

| Slot | x | y | w | h | anchor |
|---|---|---|---|---|---|
| title-top | 10 | 12 | 76 | 14 | top-center |
| title-center | 10 | 36 | 76 | 22 | center |
| lower-third | 8 | 60 | 60 | 8 | bottom-left |
| caption | 8 | 70 | 78 | 10 | bottom-center |
| corner-tl | 5 | 5 | 22 | 6 | top-left |
| corner-tr | 64 | 5 | 22 | 6 | top-right |
| corner-bl | 5 | 76 | 22 | 6 | bottom-left |
| corner-br | 64 | 76 | 22 | 6 | bottom-right |
| split-left | 5 | 28 | 39 | 30 | center |
| split-right | 47 | 28 | 39 | 30 | center |
| character-left | 5 | 40 | 40 | 60 | bottom-center |
| character-right | 46 | 40 | 40 | 60 | bottom-center |
| full-bleed | 0 | 0 | 100 | 100 | center |

Everything except characters stays within x 5 to 86 and y 5 to 82. `character-left` (x 5 to 45) and `split-right` (x 47 to 86) are disjoint, so journey J3 passes the linter in 9:16.

**1:1**

| Slot | x | y | w | h | anchor |
|---|---|---|---|---|---|
| title-top | 10 | 14 | 80 | 14 | top-center |
| title-center | 10 | 36 | 80 | 26 | center |
| lower-third | 6 | 70 | 50 | 12 | bottom-left |
| caption | 15 | 84 | 70 | 10 | bottom-center |
| corner-tl | 5 | 5 | 16 | 8 | top-left |
| corner-tr | 79 | 5 | 16 | 8 | top-right |
| corner-bl | 5 | 87 | 16 | 8 | bottom-left |
| corner-br | 79 | 87 | 16 | 8 | bottom-right |
| split-left | 6 | 32 | 42 | 50 | center |
| split-right | 52 | 32 | 42 | 50 | center |
| character-left | 5 | 32 | 38 | 68 | bottom-center |
| character-right | 57 | 32 | 38 | 68 | bottom-center |
| full-bleed | 0 | 0 | 100 | 100 | center |

Slot tables are JSON in `packages/scene-schema/slots/<aspect>.json` and are exposed as the `slots://<aspect>` resource so Claude can read them.

### 5.3 Layout linter (`layout_report`)

Input: `t` (seconds) or `scene: id` (checks several sample times across the scene). Output:

```ts
{
  t, elements: [{ id, type, box: {x,y,w,h}, slot?, visible }],
  issues: [
    { kind: 'overlap', a, b, areaPct },
    { kind: 'textOverflow', id, lines, needed },
    { kind: 'outsideSafe', id, side },
    { kind: 'outsideTitleSafe', id, side },
    { kind: 'lowContrast', id, ratio }          // text over background colour only; M1 best-effort
  ],
  summary: 'ok' | '2 issues: t1 overlaps logo (12%), sub1 outside safe area (bottom)'
}
```

Overlaps between an element and its own stack siblings, with anything in `full-bleed`, or with a `captions` element are not issues (captions are an overlay by design, like the vendor's, and sit over characters and B-roll). Runs server-side on the resolved scene with text measured by the renderer page (5.1) and cached, so it does not need a render. The first call after the browser starts pays the launch cost; the host pre-measures the bundled fonts at the common role sizes on startup so the usual edit stays under the 200 ms target in section 11.

*Settled in WP 1.4 (2026-10-30):* `lint(resolved, t)` lints the section on screen at t (the last that has started, as the page draws it) and `lintScene(resolved, sceneId?)` lints every scene at its sample times (scene start, each element start and end), with `uniqueIssues` merging repeats. Overlap is reported as a share of the smaller box and only from 0.5%; boxes may poke 1 px past a safe line. `outsideSafe` skips `full-bleed` and the bottom of `character2d`; `outsideTitleSafe` applies to `role: 'title'`. `lowContrast` uses WCAG ratios (3:1 for titles and subtitles, 4.5:1 otherwise) against the text's own background, else the topmost earlier shape covering its centre, else the section or project background; a picture or video behind the text skips the check. The linter uses resting boxes; animations are not linted.

*Changed in WP 2.13 (2026-12-25), after the first real video gave 15 issues and no fault:* a character is measured by its body, not its frame: `info.json` carries each action's `bounds` (written by `pack-character`), and `drawn` on the resolved element is their union over the actions played. Such a character is `outsideSafe` only when its body leaves the picture; one without `bounds` is still measured by its frame. A picture in the same slot as a character is its prop: the two may overlap, and the prop has no safe-area check. A text on a shape drawn before it that covers at least 95% of it is not an overlap.

## 6. MCP server (`packages/mcp-server`)

Server name `oratostudio`. Transport: stdio (`@modelcontextprotocol/sdk`), one server per client session. The server keeps one open project at a time (`project_open` switches). Tool input schemas are generated from zod. Every tool returns `content: [{type:'text', text: JSON}]` plus, for previews, `{type:'image', data, mimeType:'image/png'}`.

### 6.1 Tools (proposed, 14 for Milestone 1)

| Tool | Input (summary) | Returns | Stage |
|---|---|---|---|
| `project_open` | `path`, optional `create: {name, aspect, width?, height?, fps?, background?, transparent?}` | project summary: settings, scene list, asset list, last render | M1 |
| `project_settings` | partial settings patch (`aspect`, `background`, `style`, ...) | new settings + layout report summary if aspect changed | M1 |
| `scene_add` | `name?`, `duration?`, `after?: sceneId`, `transitionIn?`, `background?` | scene id and order | M1 |
| `scene_edit` | `id`, partial patch; also `move: {after}` and `remove: true` | scene summary | M1 |
| `element_add` | `scene`, element (any type's fields with words or numbers) | element id, resolved box, layout issues if any | M1 |
| `element_edit` | `id`, partial patch, plus ops: `size: 'larger'|'smaller'|word|px`, `moveTo: slot`, `nudge: {x,y}`, `alignTo: {target: id|'frame', edge}`, `stack: {under: id, gap}`, `zOrder: 'front'|'back'|'above:id'` | element summary, resolved box, layout issues | M1 |
| `element_remove` | `id` | ok | M1 |
| `media_import` | `path` or `url`, `id?` | asset record with probed meta | M1 |
| `layout_report` | `t?` or `scene?` | section 5.3 | M1 |
| `render_frame` | `t`, `overlay?: boolean`, `width?` (default 960) | PNG image content + text summary | M1 |
| `render_contact_sheet` | `count?` (default 12), `scene?`, `overlay?` | one PNG, each tile stamped with time and scene id | M1 |
| `render_video` | `quality: 'draft'|'final'`, `range?: {from,to}`, `scene?` | `{path, duration, renderSeconds, rung, warnings}` | M1 |
| `render_probe` | none | `{gpu, webgl: 'hardware'|'software', hwEncode, rung, fps, chrome, ffmpeg}` | M1 |
| `history` | `action: 'list'|'undo'|'redo'`, `steps?` | list of `{n, summary}` or restored scene summary | M1 |
| `character_add` | `scene`, `asset`, `slot`, `actions`, `mirror?`, `lipsync?`, `tint?` | element summary | M2 |
| `voice_generate` | `text`, `voice`, `speed?`, `provider?`, `id?` | asset record with duration, `reused` | S4 |
| `captions_generate` | `source: audioId`, `style`, `language?` | captions element summary | S3 |
| `template_apply` | `template`, `after?`, `replace: {textId: newText}` | scene id | S5 |

`element_add` for a character is just `type: 'character2d'`; `character_add` is sugar with a tighter description because models pick tools by name. Same reasoning for `voice_generate` versus `media_import`.

Settled in WP 1.0 (2026-10-29), the first four tools:

- `project_open`: `create` also takes `duration` (seconds of the first scene `s1`, default 5) so a fresh project can render at once; when the folder already has a `scene.json`, `create` is ignored and the project is opened (`created: false` in the result). The result is the project summary with the resolved settings (pixels, palette), the scene list with element ids, assets, audio ids and `lastRender`.
- `element_add`: `scene` defaults to the first scene; `element.id` is assigned when omitted (`t1`, `img1`, `sh1`, `v1`, `a1`, `c1`, `cap1`, the first free number per type); `timeline` defaults to `{start: 0, duration: 'until end'}`; `placement` is required for drawn elements and the error lists the slots. The tool's SDK input schema is deliberately loose (`type` plus any fields) so that validation runs through the scene schema and every error carries the field path and a nearest value in the 6.4 form, rewritten from `scenes[i].elements[j].x` to `element.x`. The scene is also resolved before it is written, so a timing reference to an unknown id fails at the edit, not at render. Result: id, scene, slot, resolved pixel box, global start and end, and for text the font size, line count and overflow flag.
- `render_video`: `quality` defaults to `draft`; draft resolves the scene again with the short side scaled to 480 (854x480, 480x854, 480x480) at 2 Mbit and with `p1`/`ultrafast` on rung 3; final keeps the project size at the bitrate for its height. An optional `rung` forces one rung (debugging). Output `renders/<quality>-NNNN.mp4`, numbered per quality; `project.json.lastRender` is updated. Since WP 1.5 the result carries `audio: {sources, cachedStems, normalized, ms}` (null for a silent scene).
- `render_probe`: the 6.1 shape plus `mode` (`headless` or `headed-offscreen`), `nvenc`, `notes` (the rung notes) and `file`; cached per server process and written to `renders/probe.json` of the open project.
- Errors: every tool body runs guarded; `SceneValidationError`, `ResolveError` and `ToolError` become `isError` text without a stack. A render or probe failure discards the warm page and the next call relaunches it.

Settled in WP 1.6 (2026-10-30), the other ten tools:

- Every edit goes through one path: the new scene is resolved first (page-measured text through the host, so a bad timing reference or a placement cycle fails before anything is written), then `scene.json` is written atomically and snapshotted. Results of element tools carry the element's resolved box, text fit and the layout issues that name it.
- `project_settings`: any of `aspect width height fps background transparent palette`; a new aspect drops an explicit width and height and the result carries the whole-project layout report.
- `scene_add`: `id` assigned as the first free `sN`; default duration 5; `after` inserts. `scene_edit`: `name`, `duration`, `transitionIn` and `background` (null clears), `move: {after: id | 'start'}`, `remove: true` (refused for the last scene, and while elements elsewhere are timed off its elements).
- `element_edit`: ops apply in the order patch, moveTo, size, nudge, alignTo, stack, zOrder. `moveTo` accepts the vocabulary's synonyms (`bottom` is `lower-third`). `stack: {under}` appends the element to `under`'s stack (gap words `none small medium large`, or a percentage). `zOrder`: `front`, `back`, `above:id`, `below:id` inside the element's scene. Patch errors are reported under `patch.<field>`.
- `element_remove` also removes a project audio track by id; it is refused, with the dependent timing named, while another element is timed off the id.
- `media_import`: `path` (relative paths try the project folder, then the working directory; a missing file names the nearest file in that folder) or `url` (http or https). The file is copied to `media/<id>.<ext>`; `id` defaults to the file name, made unique. ffprobe decides the kind (fonts by extension; a single picture is an image; a timed video stream is a video, with `hasAudio`; else audio) and the meta (`width height duration hasAlpha hasAudio`; alpha from an alpha pixel format or the WebM `alpha_mode` tag). Probes are cached in `media/index.json` by file name, size and mtime.
- `layout_report`: `t` (one moment), `scene` (its sample times), or nothing (the whole video); 5.3 output, issues merged across sample times.
- `render_frame`: `t` in `[0, duration)` (outside, the error names the nearest valid time), `overlay`, `width` 64 to 3840 (default 960). The frame is drawn at the project size, exactly as the render draws it, scaled to `width` in the page (8.5) and returned as PNG image content beside a text summary of the moment's layout (`ms` is the call's preview time); with `overlay` the elements with issues are drawn in red.
- `render_contact_sheet`: `count` 1 to 48 (default 12), evenly spaced over the video or one `scene`, `overlay`, tile `width` (default 320); tiles composed in the page (`renderer.contactSheet`) on a second canvas from the full-size stage, four columns up to 16 tiles, six above, each stamped `<scene> · <t> s` in a band under the tile (WP 1.8: a stamp on the tile hid corner logos and lower-thirds).
- `history`: `list` (entries with the current one marked), `undo` and `redo` with `steps`. `history/cursor.json` holds the snapshot `scene.json` equals; undo and redo write that snapshot's exact bytes back. An edit after an undo deletes the snapshots after the cursor. Opening a project with no history records the opened scene as snapshot 1 and rewrites `scene.json` once in canonical form, so the first edit can be undone exactly.
- Not yet: `render_video`'s `range` and `scene` inputs (renders are whole-video until a later WP).
- Descriptions (6.3) come from `packages/mcp-server/tools/<tool>.md` (shipped with the package): the heading is dropped, `{{slots}}`-style placeholders are filled from the schema, and examples are `- User says: ... -> tool {strict JSON}` lines that the contract tests parse and run against an example project (the ten-edit start scene plus an outro scene).
- Word arguments are plain strings in the SDK schemas and validated by the tool, so a wrong word gets the 6.4 message with the nearest value instead of the SDK's enum error. The nearest-value search now breaks score ties on edit distance (`crosfade` suggests `crossfade`, not `fade`).

Settled in WP 2.3 (2026-10-31), characters:

- `character_add`: `scene?`, `asset`, `slot` (default `character-left`, synonyms accepted), `actions` as names or `{name, duration}` (a name alone is one pass), `mirror?`, `lipsync?`, `tint?`, `timeline?`, `id?`. `asset` is a project `character2d` asset, or a name from `assets://characters`: the catalogue asset (`src: assets://characters/<name>/<video>`, `meta` from its `info.json`) is added to the project on first use and reused after. The element goes through `element_add`'s core, so an unknown action is answered under `actions[i].name` with the nearest action, an unknown character under `asset` with the nearest project or catalogue character, and a non-character asset by its kind. Element summaries of characters (this tool and `element_edit`) carry `character: {asset, actions, mirror, tint}`, where `actions` are the placed actions of the sprite timeline (`from`, `to`, `loops`, `truncated`).
- `media_import` of a character folder: `path` to a folder holding `info.json` (or to that file) copies `info.json`, every WebM, `thumbnail.png` and the licence to `media/<id>/` (`id` defaults to the character's name), probes the best video (`high.webm`, then `mid`, `low`, else the first non-mask WebM) and adds a `character2d` asset whose `meta` is the `info.json` fields with the probe's size, duration and alpha. A declared tint mask that is not in the folder is an error naming the file. This is how a CreateStudio alpha export reaches a project (D8, Stage 2 gate).
- Character edits are `element_edit` with `patch` (`actions`, `tint`, `mirror`, `lipsync`, validated like any patch) or `moveTo`; moving to the other character slot mirrors automatically (9.1). No `character_act` tool: the roadmap's "or the equivalent `element_edit` form" is this.

Settled in WP 4.1 (2026-12-24), voice:

- `voice_generate`: `text` (up to 5000 characters), `voice` (a name from `assets://voices` or the provider's own id), `speed` 0.5 to 2 (default 1), `provider` (default `edge-tts`), `id` (default the first free `voN`). Writes `media/<id>.wav` (mono, 48 kHz, 16-bit) and adds an `audio` asset with its `duration`; it places nothing, `element_add` does. `media/voices.json` records what each file says: the same text, voice, speed and provider returns the asset already in the project (`reused: true`, no snapshot), or, after an undo, adds it again from the file; the provider is not asked twice. The file is written as `<id>.partial.wav` and renamed, so a provider failure leaves the project as it was and is reported under `voice`.
- `assets://voices` lists each provider with `draftOnly` and its voices (`name`, `id`, `locale`, `gender`, `style`).

### 6.2 Resources

| URI | Content | Stage |
|---|---|---|
| `scene://current` | the current `scene.json` | M1 |
| `scene://resolved` | resolved pixels and global times (what the renderer sees) | M1 |
| `style://guide` | the vocabulary, slot names, presets, timing words, conventions, and a short worked example; generated from the schema so it never drifts | M1 |
| `slots://16:9`, `slots://9:16`, `slots://1:1` | slot tables | M1 |
| `presets://animations`, `presets://transitions` | names, defaults, one-line descriptions | M1 |
| `assets://characters`, `assets://voices`, `templates://scenes`, `styles://list` | catalogs | M2, S4, S5 |

*Settled in WP 1.6:* `scene://current` is the open project's `scene.json`, `scene://resolved` the page-measured resolve, `style://guide` a markdown page generated from the vocabulary, the type scale, the slot names and the presets, `slots://<aspect>` the slot table JSON, and `presets://animations` and `presets://transitions` the catalogues read from `packages/assets/presets`. Without an open project the scene resources answer `{error}`.

*Settled in WP 2.3:* `assets://characters` lists every folder under `packages/assets/characters/` (the server's `charactersDir`, overridable for tests): name, `src`, size, fps, facing, ground line, tint (default colour and mask file), each action's length and loop length with the default marked, and the files present. A folder whose `info.json` is invalid, has no video or lacks its declared mask is listed with `errors` rather than hidden. The style guide gained a Characters section.

### 6.3 Tool description contract

Every tool description has: one sentence of purpose, the vocabulary it accepts, and two or three examples of the form `"User says: make the title bigger -> element_edit {id:'t1', size:'larger'}"`. Descriptions are generated from a `tools/*.md` source so examples stay next to the schema and are tested (section 10).

### 6.4 Errors

All tool errors are `isError: true` with text of the form `<field>: <problem>. <nearest valid values or fix>.` Examples: `placement.slot: "bottom" is not a slot. Did you mean "lower-third"? Slots: title-top, title-center, ...`. Internal failures (browser crash, ffmpeg non-zero exit) are reported with the rung and the last 20 lines of the child's stderr, never a stack trace. After a browser or page crash the host discards the warm page, relaunches on the next call that needs it, and the failed tool call returns an error that says so; one crash never takes the server down. Output files are written as `.part` and renamed on success, so a failed render leaves no half file under its final name. *Settled in WP 1.6:* page work in a tool is raced against the page's `crash` and `close` events and the browser's `disconnected` event, so a crash fails the call at once instead of hanging it; a crashed session is marked dead, and `host.session()` replaces any dead session before the next call. The render writes `<name>.part.<ext>` (and `<name>.noaudio.part.<ext>` while audio is muxed) and renames on success.

## 7. Renderer page (`packages/renderer`)

A single HTML file produced by Vite (inlined JS, CSS and the preset JSON), loaded by the host from the asset server. No framework. Exposes `window.renderer`:

```ts
interface Renderer {
  load(scene: ResolvedScene, baseUrl: string): Promise<{ fonts: string[], assets: number }>   // preloads fonts, images, decodes first video frames
  seek(t: number): Promise<void>                // sets GSAP timeline time, updates every element, awaits video/character seeks, draws
  capture(kind: 'png'|'bitmap'|'rgba'): Promise<Uint8Array | ImageBitmap>
  overlay(opts: {thirds, safe, slots, ids}): void   // draws guides on a separate layer for previews
  measureText(specs, baseUrl): TextMetrics[]   // WP 1.4: Fabric Textbox layout; the host caches it
  overlay(opts?): void                           // WP 1.4: guides over the current frame
  probe(): Promise<ProbeResult>
  encode: {
    start(cfg: {codec, width, height, fps, bitrate, hardware: boolean, container: 'mp4'|'webm'}): Promise<'hardware'|'software'|'unsupported'>,
    frame(t: number): Promise<void>,            // seek + VideoFrame + VideoEncoder.encode with back-pressure on encodeQueueSize
    finish(): Promise<void>                     // flush; chunks were streamed to the host over WebSocket as they arrived
  }
}
```

Internals:
- Fabric 7 `StaticCanvas` with `renderOnAddRemove: false`, `enableRetinaScaling: false`, `objectCaching: false`; one Fabric object per element, created at `load`, every one with `originX: 'left'` and `originY: 'top'` (D15). Text is a `Textbox` as wide as its slot frame, wrapped by Fabric with the real font, and placed so its glyph block lands on the resolved box (anchor, scale, alignTo, nudge and stack are all in that box, WP 1.4); `seek(t)` shows an element when the active section is its own and `start <= t < end` (WP 1.0; animations in 1.2).
- Pictures (WP 1.1): an image is `FabricImage.fromURL`, a video is a `FabricImage` over a `<video>` element; `cover` scales to fill the resolved box and crops the source centred through `cropX`/`cropY`, `contain` scales to fit and centres, both from the real natural size so a wrong asset `meta` never stretches a picture; `radius` is a rounded `clipPath`, `shadow` a Fabric shadow. A shape is a `Rect` filling its box with `rx`/`ry` for `rounded` (default 24 px at 1080) and its stroke drawn inside the box. Audio elements create nothing. `ResolvedScene.assets` carries the asset list so the page can find a `src` by id; `assets://` sources map to the `assets` mount, everything else to `project`. `renderer.elements()` returns each object's id, time window, visibility and geometry (tests, and the guides overlay in WP 1.4); `window.__graph` exposes the scene graph for Playwright debugging only.
- The host serves two mounts to the page: `assets` (`packages/assets`, fonts through `FontFace`) and `project` (the open project folder, its `media/`).
- One `gsap.timeline({paused: true})`. Visibility is set by the graph on every seek from the element's window and the active section (no show/hide calls on the timeline); the nested timelines compiled from the animation presets (3.3) sit at their global start, one per animation per drawn object (WP 1.2). `seek(t)` is `timeline.seek(t, false)` followed by the animation state applied to the visible objects, then per-element `updateAtTime(t)` for videos (`currentTime` seek, await `seeked`), characters (sprite timeline lookup, video seek), captions (active words), then `canvas.renderAll()`.
- Text: Fabric `Textbox` with web fonts loaded through `FontFace` from the asset server; `measureText` uses the same Fabric object off-screen. Shaping upgrade (opentype.js or harfbuzzjs) only if a defect appears (PRD section 9).
- Overlay (WP 1.4): `renderer.overlay({thirds, safe, slots, boxes, highlight})` draws on the stage after a seek: rule-of-thirds lines, the 5% safe and 10% title-safe rectangles, every slot outline but `full-bleed` with its name, and the resolved box and id of each visible element (the boxes the linter checks), ids in `highlight` in red. The next seek erases it. `render_frame` (WP 1.6) captures it on request.
- Transitions: at a cut between scenes the renderer draws the outgoing scene to an offscreen canvas and the incoming to another, then runs the gl-transition shader on a WebGL2 canvas with `progress = (t - cutStart) / duration`, and draws the result to the main canvas. `fade` and `cut` have a 2D fallback for software WebGL.
  *Settled in WP 1.3 (2026-10-29):*
  - The window of `transitionIn` on scene i is `[start_i, start_i + duration)`, which is exactly the overlap the resolver already subtracts (3.1), so both scenes have live elements there. Inside it `seek(t)` draws scene i-1 alone and scene i alone at the same t (each with its own background, animations and video positions) into two offscreen canvases, then composites them onto the stage. Outside it nothing changes from WP 1.2.
  - `packages/assets/presets/transitions.json` (schema `TransitionPreset`) maps each vocabulary word to a gl-transitions entry (`gl`, with params) and a 2D equivalent (`twoD`): `crossfade` = `fade`, `wipe-left/right/up/down` = `wipeLeft/Right/Up/Down`, `crosszoom` = `CrossZoom` (WebGL only); `cut` and `fade` are 2D only. `cut` switches at the middle of its window; `fade` goes through the project background (through transparency for transparent output). A wipe is named for the direction its edge travels.
  - Path per boundary, chosen at `load` from the page's own WebGL renderer string: hardware WebGL draws every name that has a `gl` entry with its shader; software WebGL (SwiftShader) uses the 2D equivalent where there is one and otherwise runs the shader anyway with a warning; no WebGL uses the 2D equivalent, else a 2D crossfade with a warning. `load` returns `transitions: [{sceneId, name, path}]` and `warnings`, and `render_video` adds those warnings to its result, so a hardware render carries `warnings: []`. `load` takes `{transitions: 'prefer-2d'}` for tests that compare the two paths.
  - Shaders are the collection's GLSL ES 1.00 sources inside its standard prelude (`getFromColor`, `getToColor`, `progress`, `ratio`), compiled at `load`; textures are uploaded from the two buffers each frame with `UNPACK_FLIP_Y`. Any gl-transitions name can be added to the table later without code; letting scene.json name them directly is a schema change for a later WP.
- Alpha video: `<video>` elements with VP9 alpha WebM draw through `drawImage` into Fabric `Image`; the browser handles alpha compositing.
- Video decode is forward-only. A render visits frames in order, so each video element keeps its decode position and only advances (`currentTime` moves forward by one frame; a backward jump or a scene cut is the only real seek). This avoids a keyframe-to-target decode on every frame, which is what makes naive per-frame seeking slow on long character WebMs. Frame accuracy is checked in WP 1.1: a fixture video with a frame counter burnt in must show counter `n` at frame `n` for every frame of a 10 s clip. If `<video>` cannot meet that, the named fallback is WebCodecs `VideoDecoder` fed by a WebM or MP4 demuxer in the page (the vendor's approach), behind the same element interface. *Measured in WP 1.1 (2026-10-29):* `<video>` passes the counter test (300 of 300 frames, target = frame + half a frame, awaited on `seeked`; `loop` and `trim` through modulo and offset) but treats every `currentTime` write as a seek, about 55 ms per 1080p frame, so a full-frame clip renders at 0.56x real time (04-decisions). The `VideoDecoder` path stays the named lever for speed; see the open point in 04.
  *Settled for characters in WP 2.11 (2026-12-25):* `elements/frames.ts` gives a character its pictures. It reads the WebM once (`webm.ts`), decodes the colour stream and the alpha stream (BlockAdditional) forward with one software `VideoDecoder` each, and joins them into one `I420A` `VideoFrame`, drawn exactly as the `<video>` was. The next frame is made while the page draws. A step back or a jump starts again at the keyframe before the target. A stream that names no colour matrix gets the one a `<video>` guesses: Rec. 601 under 720 lines, Rec. 709 from there. Without WebCodecs, for another container or codec, for a file without alpha, or after a decode error, the element seeks a `<video>` as before; `elements()` reports `frames: 'decode' | 'seek'`. The plain video element still seeks: imported clips are mostly MP4, which needs its own reader.
- Character 2D (Stage 2): `info.json` action map into a sprite timeline `[{action, from, to, videoStart}]`; `seek` maps `t` to a video time inside the current action's loop range; crop applied via Fabric clip.
  *Settled in WP 2.2 (2026-10-31):* the resolver builds the sprite timeline (`ResolvedElement.sprite`, WP 2.1) and the page's `createCharacter` (`elements/character.ts`) draws it. Each `updateAtTime(t)` takes `spriteFrameAt(sprite, t - start)`, seeks the beauty `<video>` (and the mask `<video>` when the element has a resolved `tint`) to the same mid-frame time, and draws the action's crop of the beauty frame into an offscreen canvas at the drawn size (the crop is a source rectangle; placement stays in full-frame coordinates so a character never jumps between actions). With a mask the tint colour is multiplied in through it: a layer of the beauty frame's alpha filled with the colour, kept where the mask is opaque (`source-in`, then `destination-in`), composited onto the frame with `multiply`; where the layer is transparent the frame is untouched. Fabric draws the canvas as an `Image` with `flipX` for `ResolvedElement.mirror`. A frame already drawn is not redrawn (same source frame on consecutive seeks). Bottom anchoring on `groundY` is in the resolved box (9.1), so the page only uses `box`.
- Lip-sync (WP 4.3): settled in 9.3; the frame is chosen in the resolver's sprite timeline and the page needs no change. 3D may later set a `Mouth_Open` influence from the same ranges.

Determinism: no `requestAnimationFrame`, no `Date.now()`, no random without a seed; all time comes from `seek(t)`.

## 8. Render host (`packages/render-host`)

### 8.1 Browser lifecycle

- `chromium.launch({ channel: 'chrome', headless: true, args: [...] })`. The `chrome` channel is required for two reasons: the GPU (new headless mode with the full binary) and the proprietary codecs; Playwright's own Chromium has no H.264 or AAC decoder, so an imported MP4 would not play. Args: `--use-angle=d3d11`, `--ignore-gpu-blocklist`, `--enable-gpu-rasterization`, `--disable-background-timer-throttling`, `--disable-renderer-backgrounding`, `--disable-backgrounding-occluded-windows`, `--autoplay-policy=no-user-gesture-required`.
- If `probe()` reports SwiftShader: relaunch `headless: false` with `--window-position=-32000,-32000` and keep it minimised (the vendor's hidden window approach). Recorded in the probe result as `mode: 'headed-offscreen'`.
- One browser and one page kept warm per server process; `load` is called again only when the scene or assets change (hash of resolved scene plus media index).
- Asset server: a tiny `http` server on `127.0.0.1:0` serving the project folder and `packages/assets` with `Range` support (video seeking needs it) and correct MIME types. The renderer page is served from the same origin so no CORS issues.

### 8.2 Probe

`render_probe` runs: WebGL renderer string via `WEBGL_debug_renderer_info`; `VideoEncoder.isConfigSupported` for `avc1.640034` with `hardwareAcceleration: 'prefer-hardware'` plus a 10-frame test encode timed; a 60-frame draw-only loop of the throwaway scene timed; `ffmpeg -encoders` grep for `h264_nvenc`. Output is cached for the process lifetime and written to `renders/probe.json`.

### 8.3 Encode ladder (D6)

| Rung | Where the encode runs | Transport to disk | When |
|---|---|---|---|
| 1 | WebCodecs hardware in page | H.264 chunks over WebSocket to Node, `mp4-muxer` writes fragmented MP4 (or `webm-muxer` VP9 with alpha) | probe says hardware |
| 2 | WebCodecs software in page | same | rung 1 unsupported or test encode fails |
| 3 | ffmpeg in Node (`h264_nvenc`, else `libx264 -preset veryfast`) | raw RGBA frames from `capture('rgba')` over WebSocket, piped to ffmpeg stdin (`-f rawvideo -pix_fmt rgba`) | rungs 1 and 2 unavailable, or transparent output when VP9 encode in page is unsupported (then `libvpx-vp9 -pix_fmt yuva420p`) |

On rungs 1 and 2 the first `EncodedVideoChunk` arrives with `metadata.decoderConfig.description` (the `avcC` box); the page forwards it to the host with the chunk and the host passes it to `mp4-muxer`, otherwise the MP4 has no codec configuration and does not play.

Frame loop on every rung: `for f in 0..N: await renderer.seek(f/fps); await encodeOrCapture(f)`. Back-pressure: the page waits while `encodeQueueSize > 4` (rung 1 and 2) or the WebSocket buffered amount exceeds 64 MB (rung 3). Key frame every 60 frames. Bitrates: 720p 5 Mbit, 1080p 8 Mbit, 4K 40 Mbit; draft uses 480p at 2 Mbit.

Draft quality: 480p (854x480 or 480x854 or 480x480), rung as probed, audio mixed but not normalised, `-preset ultrafast` when on rung 3.

### 8.4 Audio graph

Ported from doc 03 section 2.6:
1. Per audio element: `ffmpeg -i src -af atrim=start:end,asetpts=PTS-STARTPTS,volume=v,afade=t=in:d=..,afade=t=out:st=..:d=..,atempo=s -ar 48000 stems/<key>.flac`, cached by key.
2. Mix: inputs with `adelay=<startMs>|<startMs>`, `amix=inputs=N:duration=longest:normalize=0`, then `loudnorm=I=-23:TP=-2:LRA=7` on final only, `-ar 48000`.
3. Mux: `ffmpeg -i video -i mix.flac -c:v copy -c:a aac -b:a 256k -shortest out.mp4` (for WebM alpha: `-c:a libopus`).
Audio runs in parallel with the frame loop.

*Settled in WP 1.5 (2026-10-30), `render-host/src/audio/{stems,mix,mux,run}.ts`:*
- Sources: project `audio[]`, scene-level audio elements (the resolver now lists both in `ResolvedScene.audio`, scene ones with their `sceneId` and global times), and video elements whose file has an audio stream (checked with ffprobe, cached by path, size and mtime) unless `volume: 0`. `assets://` sources resolve to `packages/assets`, the rest to the project folder.
- Stem: `atrim` (trim) > `asetpts` > `aresample=48000` > `atempo` (chained halves below 0.5) > `aloop` for looping video > `volume` > `apad` + `atrim` to exactly the element's window > `afade` in at 0 and out ending at the window's end; stereo 48 kHz FLAC in `renders/stems/<key>.flac`, the key a hash of the file (path, size, mtime) and every one of those parameters, not of the element id or position, so moving an element in time reuses its stem.
- Mix: `adelay=delays=<ms>:all=1` per stem, `amix=...:normalize=0`, then `apad` + `atrim` to exactly the scene duration, `loudnorm=I=-23:TP=-2:LRA=7` on final only, `aresample=48000`. *Changed in WP 1.8:* final renders normalise in two passes. The raw mix is written first, measured with `loudnorm ... print_format=json`, then normalised with the measured values and `linear=true` (one gain for the whole mix), the target LRA raised to the measured range when that is wider so linear mode holds. Single pass left the M0 voice-over at -22.0 LUFS; two passes give -22.7 after AAC.
- Mux: video stream copied, AAC 256k with `+faststart` into MP4, Opus 192k into WebM; no `-shortest`, because the mix is already the video's length and `-shortest` can drop a frame to AAC packet rounding. The frame loop writes `<out>.noaudio.<ext>`; the mux writes `<out>` and the temporary files are removed.
- The audio job starts before the frame loop and is awaited after it. If it fails, the render keeps the video without sound and says so in `warnings`; a scene with nothing to hear produces a video-only file and `audio: null`.
- Transparent (WebM alpha) renders are not wired into `render_video` yet; the WebM mux path is tested on its own.

### 8.5 Previews

`render_frame`: `seek(t)`, optional overlay layer, `capture('png')` at preview width (default 960 wide, scaled by CSS transform so the layout is identical to full size). `render_contact_sheet`: N seeks and captures composited into a grid with `sharp` or on a second canvas in the page, each tile stamped with `t` and scene id. Both return PNG as MCP image content.

*Settled in WP 1.7:* the stage keeps the project size and holds the scene the render draws; previews never re-resolve at a smaller size, so text wraps exactly as in the final video. `renderer.preview({t, width, height, overlay})` seeks, draws the overlay, then scales the stage into a second canvas with `drawImage` and high-quality smoothing (the capturable form of a CSS scale) and encodes that canvas as PNG. `renderer.contactSheet` takes `tile: {width, height}` and scales each seek into its tile the same way. The overlay takes `scale` (shown size over stage size) so its thinnest line stays one shown pixel. Host side, `render-host/src/preview.ts` (`previewFrame`, `previewSheet`, `previewSize`) calls `session.load(resolved)`, which is skipped when the page already holds that scene hash, and reports `{loaded, loadMs, drawMs, totalMs}`; so the first preview after an edit loads once and every later one is seeks only. A draft `render_video` loads the scene at 480p, so the preview after a draft reloads once. A preview at the project width is the stage pixel for pixel (proof in `mcp-server/test/previews.browser.test.ts`).

## 9. Stage-specific designs

### 9.1 Characters (Stage 2)

Folder `packages/assets/characters/<name>/` (first character: `nikki`): `info.json`, `high.webm` (2160 square), `mid.webm` (1080), `low.webm` (540), optional `high.mask.webm` / `mid.mask.webm` / `low.mask.webm` (tint mask, see below), `thumbnail.png`, `LICENSE`. `info.json`:

```json
{ "name": "nikki", "fps": 30, "size": {"width": 2160, "height": 2160},
  "facing": "right", "groundY": 2074, "seatY": 1500,
  "tint": {"mask": "mask", "default": "#3B6EA8"},
  "actions": {
    "idle":  {"start": 0.0,  "end": 4.0,  "loop": {"start": 0.0, "end": 4.0}, "default": true},
    "talk":  {"start": 4.0,  "end": 7.6,  "loop": {"start": 4.3, "end": 7.3}},
    "wave":  {"start": 7.6,  "end": 9.6,  "loop": {"start": 8.0, "end": 9.2}},
    "point": {"start": 9.6,  "end": 12.1, "loop": {"start": 10.1, "end": 11.6}, "crop": {"x": 0, "y": 0, "width": 2160, "height": 2160}}
  } }
```

`facing`, `groundY`, `seatY` and `tint` are optional; a CreateStudio alpha export carries only `name`, `fps`, `size` and `actions` and renders through the same element (D8). `groundY` is the ground line in source pixels, used for bottom anchoring; `seatY` is where a prop lines up under `sit`. `tint` names the mask file suffix and the colour used when a project has no `brand`.

Sequencing: for each `{name, duration}` the sprite timeline plays `start..loop.start` once, repeats `loop` to fill, then `loop.end..end` as the exit if the next action differs. `finish: true` on an action plays its exit whatever follows (2026-12-25, WP 2.13): on the last action as many whole loops as fit come before it, and the time left after it goes to the resting action, the default one or, while speaking, the first one the character can speak in. Blender export script (`scripts/blender/export_character.py`) renders each action to PNG sequences and `scripts/pack-character.ts` encodes to VP9 alpha (`libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf 24`; CRF re-measured in WP 2.4 for soft-shaded gradients) and writes `info.json` from a `actions.yaml` the artist fills in.

**Tint mask.** The renderer draws the beauty frame, then, when the asset has a tint and the element's `tint` resolves to a colour, multiplies that colour into the frame through the mask frame at the same time. The mask is a greyscale alpha video with the same timing as the beauty video (white where the colour goes). Packed as a separate `*.mask.webm` first (option a); packing it side by side in one double-width frame (option b) is tried in WP 2.4 if two decodes per frame cost too much, and the choice is recorded in `docs/04`.

*Settled in WP 2.2 (2026-10-31):*
- **Mask file and alpha.** The mask lives next to the beauty video with the suffix from `tint.mask` before the extension (`high.webm` with `"mask": "mask"` is `high.mask.webm`). The renderer reads the mask's **alpha** (white with alpha where the colour goes, transparent elsewhere); an opaque black-and-white mask would tint the whole character. The beauty frame's tint zone is rendered near white so the multiply gives the colour itself. Measured cost of the second decode is in `docs/04` (2026-10-31).
- **Mirror.** `facing` names the side the character faces as rendered. A character facing `right` is mirrored in `character-right`, one facing `left` in `character-left`; the element's `mirror: true` flips whatever that rule gives, so a vendor export without `facing` is mirrored only when asked. The resolved element carries the result as `mirror`.
- **Ground line.** In a bottom-anchored placement the resolver shifts the box down by `box.h * (1 - groundY / size.height)` so the ground line, not the source's bottom edge, lands on the frame bottom; the transparent rows under the feet hang below it (the linter already exempts a character's bottom side, 5.3). Without `groundY` the source bottom sits on the frame bottom.
- **Synthetic test character.** `scripts/fixture-character.mjs` generates `fixtures/media/gen/char.webm` and `char.mask.webm` (540 square, 30 fps, 6 s, three actions with a distinct body colour each, a white jacket as the tint zone, a nose for mirroring, feet 40 px above the bottom edge, the frame number burnt in as bit boxes) and exports the matching `info.json` as `CHARACTER.info`; `fixtures/scenes/character.json` uses it, once tinted and ground-anchored, once as a vendor-shaped asset without a mask. WP 2.4's packer takes the same files as its first input.

*Settled in WP 2.4 (2026-10-31), the art pipeline:*

```mermaid
flowchart LR
  Y[actions.yaml<br/>Blender frames] --> S[setup_scene.py<br/>camera, ground line, lights,<br/>markers per action]
  Y --> E[export_character.py<br/>beauty pass + mask pass<br/>per action]
  E --> P[render/beauty/action/NNNN.png<br/>render/mask/action/NNNN.png]
  P --> K[pack-character.ts<br/>validation pass, VP9 encode]
  K --> F[characters/name/<br/>info.json, high/mid/low.webm,<br/>*.mask.webm, thumbnail, LICENSE]
```

- **Where the source lives** (decided 2026-11-01): each character built in Blender has a source folder `art/<name>/` in the workspace, ignored by git (a 2D puppet's folder is listed below): `<name>.blend`, `textures/`, its own `actions.yaml` (a copy of the template with the real frame numbers), `LICENSE`, and `render/`, which export_character.py writes and which can be deleted and re-rendered. The .blend and the PNG renders (about 10 to 20 GB for the template's 1110 frames at 2160 px, two passes) are too large for git and are backed up outside it. Only the packed folder `packages/assets/characters/<name>/` is committed, and only once the character is final: while the art track re-packs after each new action the folder is in `.gitignore`, so the history carries one copy rather than a dozen (decided 2026-11-01; no Git LFS). A CreateStudio export needs no source folder: it is a finished video for a project's `media/`.
- **`actions.yaml`** (template in `scripts/blender/actions.yaml`, pre-filled with the brief's 13 actions) gives `name`, `fps`, `size`, `facing`, `groundY` (a row, or `auto`, the template's value: the packer measures the home pose's feet; settled 2026-11-01 after the first Blender render put the feet 8 px below the camera's ground line at 540 px, because their front edge is nearer the camera than the character's centre), `seatY`, `tint`, `encode {crf, keyframes}` and per action `frames: [first, last]` and `loop: [first, last]` in Blender frames, both ends included, plus `default` and an optional `crop`. One line per action, so Blender's Python (which has no PyYAML) reads it with the small reader in `scripts/blender/actions_file.py`; a test checks that reader against a full YAML parser on the template.
- **`setup_scene.py`** (run in the character's .blend, again whenever wanted) sets 30 fps, the square frame, transparent film, AgX, 8-bit RGBA PNG, EEVEE, motion blur off, dither on; the camera `ORATO_camera` at 85 mm on a 36 mm sensor framing a character of `--height` metres (default 1.6) so the feet stand on a ground line 4% above the bottom (row 2074 at 2160, the template's `groundY`) and the standing character fills 80% of the frame height; `ORATO_root`, an empty turned 35 degrees toward screen right to parent the rig to; a non-rendering ground guide; key, fill and warm rim area lights; collections `Character` and `Tint`; and, given `--actions`, the frame range and timeline markers at every action's start, loop start, loop end and end. `--plan` prints the camera numbers without Blender.
- **`export_character.py`** renders each action (or `--only` some) as two straight-alpha PNG sequences named by Blender frame: `render/beauty/<action>/` as lit, and, with a tint, `render/mask/<action>/`, rendered with a white emission on the `Tint` collection's objects, a holdout on every other object (so an arm in front of the jacket cuts the mask), the Standard view transform and no dither; every material and setting is put back afterwards, also on failure. It copies `actions.yaml` beside the renders (`--size` overrides the size for a quick low-resolution try, scaling a stated `groundY` and `seatY` with it). Checked in Blender 5.2.3 LTS on 2026-11-01: setup and export run headless, the beauty pass is lit through AgX on transparent film, and the mask is white exactly on the `Tint` objects. Two passes rather than two view layers, because a per-layer material swap needs the compositor, whose API changed in Blender 5. Grease Pencil objects are not swapped.
- **`pack-character.ts`** (`node scripts/pack-character.ts <src> [--out] [--sizes] [--crf] [--keyframes] [--only idle,talk] [--check] [--force]`; `--only` packs a subset of the actions in file order, the default among them, which is how the art track packs after each new action, added 2026-11-07 in WP 2.8) reads `actions.yaml` (field-named errors), checks every action folder holds exactly its frames, runs the **validation pass**, then encodes. Validation reads every beauty frame once: each action's first and last frame against the home pose (the default action's first frame), with the difference counted as pixelmatch mismatches at up to 540 px as a share of the home pose's opaque area (error above 0.25%); the feet (the lowest row with alpha of at least 128) at each action's ends against `groundY` (error beyond 0.4% of the height, at least 2 px); the loop wrap against four times the loop's median frame-to-frame change (warning); and a move of the feet between consecutive frames beyond 2% of the height (warning, since a hop is legitimate). Errors stop the pack unless `--force`; nothing is encoded. A missing `LICENSE` is a warning. With `groundY: auto` (or none) the feet reference is the home pose's lowest opaque row and that row is written to `info.json` as `groundY`; a stated row is checked as given.
- **Encode.** The frames of all actions in file order are numbered into one sequence (hard links) and encoded per size: `high` at the full size, `mid` at half, `low` at a quarter, `libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf <crf> -auto-alt-ref 0 -g <keyframes> -row-mt 1`, written as `.part` and renamed. The mask sequence is encoded the same way to `<size>.<mask>.webm`; a mask whose PNGs are fully opaque is read as greyscale and turned into white with its brightness as alpha, so a mask from another tool works too. `thumbnail.png` is the home pose 512 px wide; `info.json` is checked with the WP 2.1 loader before it is written; `pack-report.json` gives frames, seconds, every file's bytes, MB per minute and encode time, and the validation figures per action.
- **Measured** (`docs/04`, 2026-10-31): CRF 24 and a keyframe every 30 frames stay the defaults; the mask stays a separate file (option a). A 2160 px character costs four times a 1080 px one per frame, so the renderer decodes the smallest file at least the drawn size (WP 2.5, below).
- **The file that fits** (*settled in WP 2.5, 2026-11-01*). A character asset's `meta.variants` lists every size of its video that exists, `[{src, width, height}]`; with a tint a size counts only when its mask is beside it. The catalogue reader and `media_import` of a character folder fill it from the packer's file names (`high` at `info.json`'s size, `mid` at half, `low` at a quarter, rounded to even pixels); a folder whose video is named otherwise, such as a vendor export, has none and its one file plays. `meta.width` and `meta.height` stay `info.json`'s size whatever file was probed, because crops and `groundY` are in those pixels. The resolver's `pickCharacterFile` takes the smallest variant at least the drawn box width, else the largest, and sets `ResolvedElement.characterFile`; a 1080p frame picks `mid` for a character slot 672 px wide, a 480p draft picks `low`, a 4K frame `high`. The page loads that file and its mask and scales each action's crop from `info.json` pixels to the file's pixels (before WP 2.5 crops were applied in the video's own pixels, which was only right for the full-size file).
- **Synthetic source.** `makeCharacterSource` in `scripts/fixture-character.mjs` writes the WP 2.2 test character as Blender-layout PNG sequences (three actions that start and end on the home pose, a mask), with options that plant a seam, a foot jump or a loop jump, and `soft` gradient shading for the CRF measurement (`scripts/measure-character.ts`).

*Settled in WP 2.6 (2026-11-07, D16), the 2D puppet pipeline:* a flat character is drawn and animated by script and meets the Blender track at the packer.

```mermaid
flowchart LR
  D[puppet.svg<br/>parts with pivots,<br/>mouth and eye shapes] --> R[render-puppet.ts<br/>pose per frame,<br/>rasterise]
  K[actions.puppet.yaml<br/>keys per part per action] --> R
  R --> P[render/beauty/action/NNNN.png<br/>render/mask/action/NNNN.png]
  P --> X[pack-character.ts<br/>unchanged]
```

- **Source folder.** `art/<name>/` as for Blender, holding `puppet.svg`, `actions.puppet.yaml`, the same `actions.yaml` (frame ranges) and `LICENSE`; `render/` is written by the renderer and can be deleted. The SVG, the keys, `actions.yaml` and `LICENSE` are small text and **are committed** (`.gitignore` lets exactly those four through `art/`; decided 2026-11-07 in WP 2.7, once the first drawing existed: the drawing is the character's whole source and a diff of it is readable). `render/` and anything else in the folder stay ignored.
- **`puppet.svg`.** One drawing in the home pose at the character's square size, 3/4 toward screen right, feet on the ground line. Every movable part is a `<g>` with `id="part:<name>"` and `data-pivot="x y"` in SVG pixels; parts nest (a hand inside a forearm inside an upper arm), so a parent's rotation carries its children. Alternative shapes for one part (mouth shapes, open and closed eyes, a pointing or an open hand) are sibling groups `id="shape:<part>:<shape>"` of which one is shown per frame. Parts of the tint zone carry `data-tint="1"`. Draw order is layer order. No text, logos or one-sided details, because the right slot mirrors the character. A shape group may hold parts, which then show only with that shape; this is how a far limb is drawn in front of the body for one action: a stand-in (`arm-far-front` with its forearm, cuff and hand) between the jacket and the near arm, its first shape empty so it is off by default, and an action that brings the far hand forward shows it and keys it exactly as the far arm (WP 2.10, the clap). A key's `scaleY` foreshortens a part along its length (with its children), for a forearm pointing toward the camera (the shrug).
- **`actions.puppet.yaml`.** Per action, keys as `{at, part, rotate, x, y, scale, ease}` with `at` in Blender frames (the same numbers `actions.yaml` names, so that file is unchanged and the packer reads it as before) and `ease` one of `linear`, `in`, `out`, `in-out`; a `shapes` track of `{at, part, shape}` steps for mouth and eye changes; and a `spring` list naming parts that follow their parent's motion with a damped lag (the curls). Every action's first and last frame is the home pose: the renderer keys it there itself, so the packer's home-pose check holds by construction.
- **`scripts/puppet/render-puppet.ts`** (`node scripts/puppet/render-puppet.ts <art folder> [--out] [--size] [--only] [--still <action>:<frame>]`): for each frame it interpolates the keys, writes the posed SVG and rasterises it with `@resvg/resvg-js` to `render/beauty/<action>/NNNN.png`, straight alpha. The mask pass renders the same pose on an opaque black background with tint parts white and every other part black, so a hand in front of the jacket cuts the mask; the packer reads such an opaque greyscale mask as brightness-to-alpha already. `--size` renders small for a quick look and scales a stated `groundY` and `seatY` as the Blender exporter does; `--still` renders one posed frame for review. The rasteriser is deterministic, needs no browser and renders a 2160 px frame in well under a second; Chrome through Playwright is the fallback if an SVG filter it lacks is ever wanted.
- **`scripts/puppet/motion.ts`** (`node scripts/puppet/motion.ts <art folder> [--out] [--only] [--size] [--tint] [--strip] [--crop] [--mirror] [--no-video]`; WP 2.10): the quick look at actions in motion, straight from the source with no pack and no Chrome. Per action it writes a strip of frames across the intro, loop and exit (each stamped with its frame number, loop frames on a blue band), an MP4 of the intro, the loop twice and the exit at the puppet's fps, one MP4 of the chosen actions chained, and `motion.md` with the numbers (the usual step between loop frames, the change across the loop wrap, flagged when over four times the usual step, and the largest change from the first frame). Frames are the tinted beauty pass on a plain background. Default output `<art folder>/preview/`, which git ignores. It is the check to run after any change to `puppet.svg` or the keys, before the 2160 render and the pack; the packed result is still proven through the renderer by the e2e tests.
- **Limbs, targets and contacts** (WP 2.12, 2026-12-05, `scripts/puppet/limbs.ts`; the first two motion rules below). `actions.puppet.yaml` may define `limbs`, each `{upper, lower, end, cap?, hipRadius, kneeRadius, fill, shade?}`: `upper` is the part from the hip to the knee (its pivot is the hip), `lower` the part from the knee down beside it in the same group (its pivot is the knee), `end` the foot or hand inside `lower` (its pivot is the point that is placed), `cap` a part inside `lower` that the joint is drawn in. An action then keys `targets` as `{at, limb, side, lift, turn, ease}`: where the end is, in px to screen right and up from its home position, and the lower part's turn about the knee; both ends of the action are home (0) as for keys. Per frame the tool carries the lower part, at its drawn length, to where the end must be, counter-turns the end so a foot stays level, and **redraws the upper part** as a tapered span from the hip to the knee with a shadow on its underside (a `drawn` entry on the pose, written in place of the part's shapes; on the mask in black). The character is seen from the front, so a span shorter than the upper part's length is the knee coming toward the camera; a span longer than it cannot be reached and is reported. The end is placed in the space the limb's group moves in, so a target of zero holds a foot on the floor while the hips drop or shift. The group may only move, not turn or scale, and `lower` takes no keys of its own. `contacts` as `{part, from, to, tolerance?}` name a part that must hold still over a run of frames (a planted foot, a resting hand); a pivot that drifts more than the tolerance (1 px) is reported with its worst frame. Reports are lines in `motion.md` ("Motion rules broken"), on the motion check's console (`RULE ...`) and from `render-puppet --check`; nothing is corrected by the tool. An action with no targets poses exactly as before.
- **Follow-through on the joints** (WP 2.12, 2026-12-06, `scripts/puppet/follow.ts`; the weight and follow-through rule below). `actions.puppet.yaml` may carry `follow: {weights: {<part>: <percent of body mass>}, strength, settle}` and an action turns it on with `follow: true` (`hold: [parts]` keeps named parts on their keys). Each weighted part's keyed turn is then the target of a damped spring: per frame the speed gains `(target - turn) * stiffness`, keeps `damping` of itself, and moves the turn. Stiffness and damping come from the weight (`springFor`: a hand at 0.6 reaches its key in about three frames, the trunk at 50 in about five, both passing it by 7 to 8 percent and settling). It runs before the limbs are solved and before the curls' `springs`, on turns only. Three things are kept by construction: the first and last frames stay on the keys (the spring fades over `settle` frames at both ends); the loop repeats (it is run until it settles into its own cycle, the intro is eased onto that, and the exit starts from it; the loop comes from `actions.yaml`); and a part that is in contact, or carries a part that is (the leg over a planted foot, the arm over a resting hand), holds to its keys for that run, as do the parts a limb places. An action without `follow: true` poses exactly as before.
- **Joint limits, balance and gravity timing** (WP 2.12, 2026-12-06; the remaining motion rules below). `limits: {<part>: {rotate: [least, most]}}` gives how far a joint may turn from the home pose as seen from the front; a pose past one is reported with its worst frame. They are guard rails for a front-on drawing (a head tilts 25 degrees, a wrist 75, an elbow 155 either way since the sign depends on how the arm is turned), not anatomy by axis. `balance: {sex, masses: [{part, segment, share, at}], feet, halfWidth, floor, margin}` places her weight as points drawn in her parts' own coordinates and names the feet. Each point names a segment of the human body model (`head`, `trunk`, `upper-arm`, `forearm`, `hand`, `thigh`, `shin`, `foot`) and its weight is read from `scripts/puppet/body/human.yaml` for the character's `sex`, so both views use one weight list (2026-12-26, WP 2.17); `share` splits a segment drawn as several parts (Nikki's torso 0.76 and pelvis 0.24 of the trunk). A point may give a written `weight` in place of `segment` only for a figure that is not a person; per frame the centre of weight across the frame must lie over the footprints of the feet that are on the floor (within `floor` px of their home height), widened by `margin`, or over a seat the action names with `seat: {from, to, x: [left, right]}`. With no foot down and no seat she is in the air and is not judged. A frame outside is reported with the distance. Three eases are added for keys: `fall` (gains speed all the way, the same curve as `in`) and `rise` (loses it, as `out`), named for a body moving under gravity, and `land`, which reaches its key early, sinks about 7 percent past it and comes back.
- **Packing.** `pack-character.ts` unchanged: validation pass, VP9 at high, mid and low, masks, `info.json`, thumbnail, LICENSE, report. The 2D character takes `groundY: auto`.

#### Motion rules (decided 2026-12-05, D17)

Every character action, in either look, is keyed and reviewed against these rules. They run in the build tools only and are baked into the packed clip; the renderer is unchanged and render time does not move (D17).

**They are common to every video (2026-12-06, owner's direction).** A video shows characters only through packed clips, so a rule enforced where clips are built holds in every scene, template and render. Three things make them standing rather than per action: (1) a character declares `limits`, a `balance` weight map and `follow.weights` before an action is keyed, and `render-puppet` prints `RULE not checked` while any is missing; (2) follow-through is on for every action (`follow.default`, true), and an action leaves it only with `follow: false`; (3) `render-puppet` refuses to write frames for an action with a rule reported, the way the pack refuses on a validation error, and `--force` exists to look at a broken pose, not to pack one. Parts that touch (a hand on the chin, hands that clap, a foot on the floor) are marked as `contacts`, which also pins them against follow-through. The 3D look takes the same rules into the Blender scripts at Stage 2b. "Today" says how a rule is held before WP 2.12; "WP 2.12" says what the puppet tools will do.

| Rule | What it means | 2D puppet, today | 2D puppet, WP 2.12 | 3D (Blender, Stage 2b) |
|---|---|---|---|---|
| **Place the end, solve the limb** | A key says where a foot or hand is; the hip, knee, shoulder and elbow follow from it. A limb that bends toward the camera is shown by its drawn in-between shapes, picked by how short it reads. | By hand, or a one-off generator (the `sit`) | A limb target in the keys; the tool sets the rotations and picks the shapes | IK constraints on the rig |
| **Joint limits** | Each joint has an allowed range: a knee and an elbow bend one way only, a head turns only so far. | `limits` per part, reported (built 2026-12-06) | Limits per part; a pose outside is flagged with its frame in `motion.md` | Rotation limits on the bones |
| **Balance** | The body's weight stays over what holds it: the feet when standing, the seat when sitting, one foot during a step. | `balance` weight map and feet, a `seat` per action, reported (built 2026-12-06) | A centre of weight from the per-part weights, checked against the support; flagged in `motion.md` | The same check on the rig |
| **Contacts hold** | A planted foot, a resting hand and a seated hip do not slide while they are in contact. | By eye at review | A part marked planted over a frame range; movement beyond a pixel is flagged | IK targets pinned to the floor or the prop |
| **Weight and follow-through** | Nothing stops dead. Light parts (curls, hands, a hanging foot) lag and settle after the part that carries them; heavy parts (torso, pelvis) start and stop slowly. | `springs` on the curls; from 2026-12-06 `follow` on every weighted joint of an action that turns it on | `follow` (built 2026-12-06): a spring per joint from its weight, weights from a standard body-segment table | Spring or jiggle bones, baked to keys |
| **Gravity timing** | A fall speeds up all the way down; a landing squashes a little and settles; a rise starts slow. Sitting down, a hop and each footfall follow this. | `fall`, `rise` and `land` eases (built 2026-12-06) | `fall` and `land` eases | The same curves on the keys, or a short simulation baked to keys |

- **Checks are reports, not changes.** A rule that fails is listed in the motion check's report with the action and frame, as the loop-wrap seam is today. No tool redraws or re-keys by itself.
- **Opt in per part and per action.** A new spring, limit or target is added to one part of one action at a time, so an approved action renders identical frames until someone chooses to change it; a test holds that.
- **Props** are pictures in `packages/assets/props/` (source `art/props/*.svg`), drawn in the character's own frame width and cropped at the ground line, so an image of one in the character's slot lines up with no nudge. `chair.png` has its seat at Nikki's `seatY` (2026-12-25).
- **A seated or leaning pose is shown with what holds it.** A scene that uses `sit` places a prop at `seatY`; a review clip of such an action draws a stand-in prop, since balance cannot be judged without it (found 2026-12-05: a crossed-leg sit with no chair read as standing on one leg).
- **Lesson checks (2026-12-25, `lessonIssues` in `scripts/puppet/drawn.ts`).** A fault the owner names on review is turned into a measurement, so it is found by the build the next time and not by the owner. A drawn action's module exports `body(i)`: the torso's `lean` and the `head`'s tilt in degrees, the `hip`, the `shoulders`' turn, each arm's `swing` and `elbow`, and points of the `hair` with whether each is `rooted`. Checked on every frame: the body leans at most 6 degrees and the head tips at most 8 ("an old person's walk"); rooted hair moves at most 1 px on the head, and the ends move only within 12 frames of the body moving ("false hair"). For an action that travels, through its loop: each knee is bent at most 12 degrees as its foot lands and comes within 10 of straight while it carries her ("legs always bent"); the shoulders turn at least 20 px, each arm swings at least 30 degrees and each elbow bends at least 6 ("a mummy's walk"). A frame that leans, tips its head or snaps a knee on purpose (a bow, a kick) lists `lean`, `head` or `snap` in `body(i).meant`, with the reason in a comment; a `snap` frame's knee may change 45 degrees a frame instead of 18. A module without `body(i)` is reported. Nikki's `walk-across` passes all of them unchanged. The limits are `LESSON_LIMITS`; a new lesson adds a line there, a planted fault in `drawn.test.ts`, and a row in `docs/09`.
- **The human body model (2026-12-26, WP 2.16, `scripts/puppet/body/`).** `human.yaml` holds, for a woman and a
  man, how far each joint bends each way (hip, knee, ankle, shoulder, elbow, wrist, neck) and the share of body mass
  each part carries with where its centre sits. Every number is copied from a published table named in the file's
  `sources`; none is from memory. A character's `side/body.json` gives her sizes in the drawing's pixels (floor, hip,
  thigh, shin, foot, shoulder, upper arm, forearm, hand, neck and three head and trunk points), her sex, and how tall
  she would be in metres; it may narrow a joint's range under `limits` and may never widen one. A drawn action
  reports her joints on each fully side-on frame as `body(i).pose` (trunk offset and lean, neck, each leg's hip,
  ankle, sole tilt and whether it is down, each arm's turns). `modelIssues` in `drawn.ts` then solves every joint and
  reports, with the frame: a joint more than `MODEL_LIMITS.joint` (0.5) degrees past its range; a leg asked to reach
  more than 0.5 percent past its length; and **balance**. Balance is judged moving (Hof, Gazendam and Sinke 2005): her
  centre of weight, carried on by its own speed (`x + v / sqrt(g / l)`), must come down on the ground her down feet
  cover, or on the spot a foot in the air lands on within 0.5 s, give or take 5 percent of her leg. A foot with its
  heel up covers its ball and toes; with both feet in the air nothing is judged. A frame exempts itself in `meant`
  with `balance` or a joint's name (`ankle-near`). The model checks the side view only; the front view keeps the
  character's own `limits` and `balance`. It runs in the build tools only, never at render time.
- **Physics does not act.** Poses and timing are designed first; the rules check them and add weight and settle. No action is produced by a free simulation.

#### Nikki: character brief (settled 2026-10-31, D13)

**Who she is.** The viewer's cheerleader friend. Late 20s, a young professional host for explainers, product promos and social clips. Jolly, happy, "you go girl" energy: she celebrates the viewer's wins, makes the hard part feel doable and lands a joke now and then; her wit is warm and never at the viewer's expense. A real smile is her resting face. Her idle is light (sway, blink, an occasional small bounce) so she stays bearable under long narration; the big energy lives in the actions.

**Look.** Soft, stylised 3D (Pixar-like): head-to-body about 1 : 5.5, big round expressive eyes, soft key light with warm rim light, no hard outlines. Fair skin, dark brown voluminous curly bob with light secondary motion (jiggle bones or a simple spring), full brows that carry the wit, a wide smile with visible teeth when talking. Smart-casual outfit: cropped jacket over a cream top, warm-grey chinos, white sneakers. The jacket is the **tint zone** and takes the project's `brand` colour; default **denim blue**. No text, logos or one-sided details on the outfit, because she is mirrored for the right slot.

**Framing.** Full body, head to sneakers, in the 2160 square, facing 3/4 toward screen right (made for `character-left`, mirrored in `character-right`). *The flat 2D look (approved 2026-11-07, WP 2.7) is drawn front-facing and centred instead, with shoulder-length hair, at the owner's request; the 3/4 framing stays for `nikki-3d`.* One fixed camera for every action, about 85 mm equivalent. Feet on one ground line about 4% above the bottom edge; headroom for a hop and a raised arm. Every action starts from the idle home pose and its exit returns to it, so any cut on a loop boundary is seamless (Stage 2 gate).

**Actions.** All loops in place (walk is a treadmill cycle; the renderer moves the element). Times are targets; `actions.yaml` holds the real numbers.

| Action | Intro | Loop | Exit | Notes |
|---|---|---|---|---|
| `idle` (default) | – | 4.0 s | – | Light sway, blink, occasional small bounce or curl flick. Smiling. |
| `talk` | 0.3 s | 3.0 s | 0.3 s | Mouth flaps baked in, hand beats, brow pops. Stage 4 gates talk against idle by amplitude. |
| `listen` | 0.4 s | 3.0 s | 0.4 s | Nods, "mm-hm" smile, head tilt. |
| `point` | 0.5 s | 1.5 s | 0.5 s | Arm aims inward and up about 30°, where a title usually sits. |
| `present` | 0.5 s | 1.5 s | 0.5 s | Two open palms, "ta-da", toward the content area. |
| `wave` | 0.4 s | 1.2 s | 0.4 s | Big friendly wave; the curls bounce. |
| `thumbs-up` | 0.4 s | 1.5 s | 0.4 s | Both thumbs up either side of the head; a wink on the intro. |
| `clap` | 0.3 s | 1.5 s | 0.3 s | Joyful quick claps, on her toes. |
| `celebrate` | 0.4 s | 1.5 s | 0.5 s | Fist pump with a little hop; the hop is in the intro, the loop is the pumping. |
| `shrug` | 0.4 s | 1.0 s | 0.4 s | Palms up, the shoulders lifted around the neck, brows up, lopsided grin. |
| `think` | 0.5 s | 2.0 s | 0.5 s | Hand on chin, eyes up and to the side. |
| `walk` | 0.5 s | 1.0 s | 0.5 s | Bouncy in-place walk cycle. The flat 2D look walks facing the camera, as she is drawn (2026-12-06); toward screen right is kept for the 3D look. |
| `sit` | 1.0 s | 3.0 s | 1.0 s | Sits facing the camera, then crosses the near leg over the far knee; uncrosses before standing. Nothing is rendered under her: a scene places a chair or stool at `seatY`, and without one the pose does not read as sitting (2026-12-05). |

| `walk-across` | 0.67 s | 1.0 s | 0.8 s | Added 2026-12-25 (WP 2.14). Seen from the side, crossing the frame: turns to the side, walks one stride a loop, turns back to the viewer as she stops. |
| `karate` | 2.33 s | 2.4 s | 2.47 s | Added 2026-12-25 (WP 2.15). Seen from the side, in place: turns to the side, bows, steps back into a front stance; the loop is a rear-hand punch, a front-hand punch and a front kick with the rear leg; then she stands, bows and turns back to the viewer. Her face is set from the stance on and she shouts on the kick. She does not speak in it (D18). Drawn by `side/karate.mjs` with no `travel`. |

*Walking across the frame (WP 2.14, 2026-12-25).*
- **In a scene** an action with `travel` needs `from` or `to` (`left`, `right`). `from` comes first: she walks in from just outside that side to her slot and turns to the viewer. `to` comes last: she turns and walks out. It takes no duration: the distance sets the number of strides. Walking in starts part way through a stride, so she is in view within a few frames. She faces the way she walks and, standing, the side her slot gives her; the home pose is near enough symmetrical for the change. She does not speak while walking (D18: no `speech`).
- **`travel: {intro, loop, exit, stop}`** in `actions.yaml` and `info.json`: source pixels covered by each part and the seconds of the exit until she stands. The loop moves evenly; the intro and exit are the cubic with that distance and speed 0 and the loop's speed at its ends (`travelAt`). The ground is moved on the character's own frame grid, by the frame shown, so a planted foot holds at any project frame rate. The shift is added to whatever an animation does.
- **`drawn: side/walk.mjs`** in `actions.yaml`: the action is drawn by a module of the source folder, not posed from `puppet.svg`. It exports `frame(i)` (an SVG with the tint zone in `<g data-tint="1">`, or null for the home pose), `travel(i)` and `track(i)` (each foot: down or not, contact point, lowest point, tilt, knee). `render-puppet` checks every frame before writing one and stops on a planted foot that slides over 1 px, a shoe more than 1 px in the floor, a knee or foot whose speed changes by over 18 degrees in a frame, or a `travel` that is over 0.5 px from the drawing.
- **A new pack and older projects:** a project keeps a copy of a catalogue character's timings but plays the catalogue's video, so a new pack would make it play other frames. `project_open` compares the copy with the current `info.json`, updates it (one history step) and names the character in `charactersUpdated`.
- **Motion and artwork are separate (2026-12-26, WP 2.16).** A side-view action is shared code in `scripts/puppet/side/` that works on any body: `gait.mjs` (the measured walk and its solver), `fit.mjs` (fits the walk to one body's legs and writes her `fit.json`), `walk.mjs` (`walkAcross`: the turn, the stride, the turn back) and `karate.mjs`. Each takes `{ body, art }`: the character's `body.json` and her drawing functions, and returns `frame`, `travel`, `track` and `body` for the build tools. Distances in an action are written for a leg of 800 units and scaled to the character's leg; angles are the same for every body. The character's folder holds only what is hers: `side/body.json`, `side/fit.json`, her artwork (`side.mjs`: `walk(W)` and `pose(P)` draw one side-on moment from numbers; `turn.mjs`: `turn(F)` draws one moment of the turn, with `HANG` and her hair points), and one short module per action that joins the two (`side/walk.mjs`, `side/karate.mjs`), which `actions.yaml` names. `body.json` also gives `front`: where her ankles and hips are when she faces the viewer.
- **The gait** is solved from measured human walking (`scripts/puppet/side/gait.mjs`, the character's `fit.json`): the knee is 9 degrees at landing, 14 under her weight, 5 to 7 as the leg passes back, 58 in the swing. The turn blends each front shape into its side shape while one foot stays planted; the head leads and she blinks.

13 actions; the template's target times total 37 s of video (1110 frames). Size per minute at 2160 px is measured in WP 2.4 (`docs/04`); the vendor's `high.webm` is 247 MB for 113 s.

**Render and package.** 30 fps, AgX, film-transparent background, straight-alpha PNG sequences per action for beauty and mask. `high` 2160², `mid` 1080², `low` 540². Blender's render dither stays on; soft gradients band under VP9, so the CRF for `high` is measured, not assumed.

**Art track.** Built by the owner in Blender; `LICENSE` states full ownership, with any third-party base mesh, hair or texture licence listed. The repo carries the work that is not modelling, rigging or acting: `scripts/blender/setup_scene.py` (camera, ground line, lights, AgX, transparent film, 30 fps, a `Tint` collection for the mask pass), the pre-filled `actions.yaml` template, `export_character.py`, `pack-character.ts`, and a validation pass in the packer that checks every action starts and ends on the home pose, flags a jump in the feet or ground line, and reports file sizes. Order: turnaround and expression stills; model and rig (Rigify body, shape-key or bone face, curl springs last); `idle` and `talk`, packed and tried in a scene at once; `wave` and `point`, enough for the Stage 2 gate; the other nine, one re-pack each. The engine (WP 2.1 to 2.4) does not wait: it is built against a synthetic test character.

### 9.2 Captions (Stage 3)

STT: `faster-whisper` through a small Python CLI (`scripts/stt.py`, word timestamps on), or `whisper.cpp` binary; chosen by availability, output normalised to `{words: [{w, s, e}]}` in `media/<audioId>.words.json`. Sentences are split on punctuation and pauses over 0.6 s, max 6 words per caption line in 9:16, 10 in 16:9. The 12 styles are preset JSON: fill, stroke, active-word highlight colour and scale, background pill, position slot, in/out animation, emoji mode.

### 9.3 Voice (Stage 4)

`voice_generate` provider interface (`packages/mcp-server/src/voice/provider.ts`, settled in WP 4.1): `synthesize({text, voice, speed}, file)` writes a mono 48 kHz WAV; a provider also gives its `name`, `voices` and `draftOnly`. Providers: `edge-tts` through its Python command line (the text goes by file; English and Hindi voices are listed in `packages/assets/voices/edge-tts.json`, taken from the service on 2026-12-24), then OpenAI and ElevenLabs (WP 4.2). `edge-tts` is `draftOnly`: the service is reached unofficially and no terms were found that allow publishing its audio.

**Mouth movement (D18, settled in WP 4.3, replaces switching between `talk` and `idle`).**

- *Packing.* An action in `actions.yaml` may carry `speech: [moving]`, `[still]` or both: it is packed again with the same body on every frame and the mouth moving or still; a version left out is the action as drawn. `actions.puppet.yaml` says how the mouth speaks: `speech: {part, still, moving: [[shape, frames], ...]}`. `render-puppet` writes `<action>.moving/` and `<action>.still/` beside the action (the mask is the action's own); the packer puts them after every action, so no action moves in the video, refuses a version that differs in more than a mouth-sized box, and writes `speech: {moving?, still?}` (start seconds) on the action in `info.json`. Nikki speaks in `talk` (both, since its drawn mouth rests in the intro and exit), `wave`, `point`, `present` and `shrug`.
- *Hearing.* `findSpeech` (`scene-schema/src/speech.ts`): loudness per 10 ms, heard within 30 dB of the clip's loud parts and above -50 dB, gaps under 0.15 s closed, bursts under 0.05 s dropped. The server listens to an audio asset when a character's `lipsync` first names an element that plays it, and keeps the ranges in the asset's `meta.speech`, so resolving stays pure.
- *Choosing.* `lipsync` names an audio element. The resolver puts the voice's ranges, in element time and after trim, speed and start, into the sprite timeline; `spriteFrameAt` takes the moving version for a frame whose middle is inside a range and the still one otherwise. The page draws the frame it is given and knows nothing of speech.
- *The dialogue rule.* Under `lipsync` an action with no speaking version is refused, naming the ones that have one. A silent action goes in its own element without `lipsync`.

### 9.4 Templates and styles (Stage 5)

A template is a project folder zipped with `template.json` `{name, description, slots: [textIds...], tags}`. `template_apply` unzips to a temp dir, re-ids elements, copies media into the project, inserts the scene. Styles are JSON `{palette: {brand, accent, fg, bg, muted}, type: {title, subtitle, body, caption, label: {font, size, weight, lineHeight}}, captionStyle, transition}`; colour tokens in elements resolve through the active style at render time.

## 10. Testing

| Level | What | How |
|---|---|---|
| Schema | valid and invalid scenes, vocabulary resolution, nearest-value messages | vitest, fixtures |
| Layout | slot resolution per aspect, text fit, stack, linter issues | vitest on `resolveScene` with a mocked font metrics table |
| Tool contracts | every example in every tool description runs and validates; every tool rejects a malformed call with a corrective message | vitest spinning the server in-process with the SDK's in-memory transport |
| Golden frames | `render_frame` at fixed times on fixture projects compared with `pixelmatch` (threshold for font antialiasing) | vitest, tagged `browser`, runs where Chrome exists |
| End to end | M0 video and the ten-edit script (PRD section 7) through the MCP server, result MP4 probed with ffprobe for duration, fps, stream count | vitest `e2e` tag; also run manually before closing a stage |
| Measurements | probe output, render seconds per 10 s of 1080p30, preview latency | written to `renders/probe.json` and copied into `04-decisions` at each stage close |

## 11. Performance targets

| Metric | Target | Where measured |
|---|---|---|
| 1080p30 final render | faster than real time on GTX 1650 Ti | Stage 0 gate, Stage 1 gate |
| `render_frame` warm | under 1 s | Stage 1 |
| `render_frame` cold (browser launch + load) | under 5 s | Stage 1 |
| Contact sheet, 12 frames | under 5 s warm | Stage 1 |
| Draft 20 s video | under 15 s | Stage 1 |
| Tool call round trip for an edit (validate + snapshot + linter), browser warm and fonts pre-measured | under 200 ms | Stage 1 |

Golden-frame thresholds are set on the hardware WebGL path. On software WebGL (SwiftShader) transition frames differ in antialiasing and are only checked to render without error; text, image and shape goldens must match on both.

## 12. Security and licensing

- The server reads and writes only inside the open project folder, `packages/assets`, and its own temp dir. `media_import` copies files in; it never links out.
- The asset server binds to `127.0.0.1` on a random port with a per-session token in the URL.
- No network calls during render. TTS and STT providers are called only by their tools, with keys from environment variables, never stored in the project.
- `packages/assets` carries a `LICENSE` per subfolder. Nothing from the vendor's library is checked in; the CDP discovery scripts stay in `docs/discovery-4.0` as research and are not imported by any package.

## 13. Confirmed items

Accepted on 2026-10-27 (`04-decisions` D12): tool names and count in 6.1 (14 for M1); slot values in 5.2; vocabulary in 3.4; `shape` limited to rect and rounded in Milestone 1; draft resolution 480p and preview width 960; edge-tts and faster-whisper first. The sections above are no longer marked proposed. First character: Nikki (D13); her brief was written into 9.1 on 2026-10-31 when Stage 2 opened.

Revised later on 2026-10-27 after the plan audit: slot tables in 5.2 moved inside the safe areas and made disjoint for the pairs listed in 5.1 (the originals put `corner-tr` past the safe line and `character-left` over `split-right` in 9:16, which would have failed the ten-edit gate by construction); `palette` added to settings for M1 so `brand` resolves before styles exist; the audio two-homes rule in 3.1; text fit measured only by the page (5.1); forward-only video decode with a frame-accuracy check (7); crash recovery (6.4); Node 20, system ffmpeg first, vitest projects (2).
