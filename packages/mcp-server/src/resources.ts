import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { assetsDir } from '@oratostudio/render-host'
import {
  ALIGN_SIDES,
  ASPECTS,
  COLOR_TOKENS,
  DURATION_SYNTAX,
  EASES,
  GAP_WORDS,
  IN_OUT_PRESETS,
  LOOP_PRESETS,
  PALETTE_DEFAULTS,
  SIZE_STEPS,
  SIZE_WORDS,
  SLOT_TABLES,
  TEXT_ROLES,
  TIMING_SYNTAX,
  TRANSITIONS,
  TYPE_SCALE,
  Preset,
  TransitionPresets,
} from '@oratostudio/scene-schema'
import { catalogueSummary, listCharacters } from './characters.js'
import { requireProject, type Context } from './context.js'
import { describeError } from './errors.js'

// Resources (spec 6.2): the current scene, the resolved scene, the style guide, the slot
// tables and the preset catalogues. Everything but the scene is generated from the schema and
// the asset files, so it never drifts from what the tools accept.

type Contents = { contents: { uri: string; mimeType: string; text: string }[] }

const json = (uri: string, data: unknown): Contents => ({
  contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }],
})

const markdown = (uri: string, text: string): Contents => ({
  contents: [{ uri, mimeType: 'text/markdown', text }],
})

export function animationPresets() {
  const dir = join(assetsDir(), 'presets', 'animations')
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => Preset.parse(JSON.parse(readFileSync(join(dir, f), 'utf8'))))
    .map((p) => ({ name: p.name, type: p.type, duration: p.duration, description: p.description }))
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name))
}

export function transitionPresets() {
  return TransitionPresets.parse(
    JSON.parse(readFileSync(join(assetsDir(), 'presets', 'transitions.json'), 'utf8')),
  ).map((t) => ({
    name: t.name,
    duration: t.duration,
    description: t.description,
    needsWebgl: t.twoD === null,
  }))
}

/** The actions a character may play during its own dialogue (decision D18). */
export const SPEAKING_ACTIONS = ['talk', 'wave', 'point', 'present', 'shrug'] as const

/** The style guide: the whole vocabulary on one page, generated from the schema. */
export function styleGuide(): string {
  const roles = TEXT_ROLES.map((r) => {
    const t = TYPE_SCALE[r]
    return `| ${r} | ${t.base} | ${t.min} | ${t.weight} |`
  }).join('\n')
  const slots = ASPECTS.filter((a) => a !== 'custom')
    .map((a) => {
      const table = SLOT_TABLES[a as keyof typeof SLOT_TABLES]
      const names = Object.keys(table.slots).join(', ')
      return `- ${a}: ${names} (boxes in \`slots://${a}\`)`
    })
    .join('\n')
  const bases = [...new Set(IN_OUT_PRESETS.map((p) => p.replace(/-(back|bounce|elastic)$/, '')))]
  return `# Oratostudio style guide

Words are first-class values: say where, how big and when in words; pixels are an escape hatch.
Every tool takes these words and answers a wrong one with the nearest right one.

## Frame
- aspect: ${ASPECTS.join(', ')} (1920x1080, 1080x1920, 1080x1080; custom needs width and height)
- safe area 5% on every side; titles stay inside the 10% title-safe area
- slots:
${slots}

## Text
| role | size at 1080 px | minimum | weight |
|---|---|---|---|
${roles}

Sizes: ${SIZE_WORDS.map((w) => `${w} (x${SIZE_STEPS[w]})`).join(', ')}, or larger / smaller one step. Text shrinks to its role minimum, then wraps; anything that still does not fit is reported, never clipped.

## Colour
Tokens ${COLOR_TOKENS.join(', ')} (defaults ${Object.entries(PALETTE_DEFAULTS)
    .map(([k, v]) => `${k} ${v}`)
    .join(', ')}), CSS colour names, or hex.

## Timing
- start: ${TIMING_SYNTAX}
- duration: ${DURATION_SYNTAX}
Scene-level audio and elements are timed from their scene's start; project audio from the video's start.

## Motion
- in and out presets: ${bases.join(', ')}; each also -back, -bounce, -elastic
- loops: ${LOOP_PRESETS.join(', ')}
- split text: {by: word or letter, stagger: seconds}
- eases: ${EASES.join(', ')}
- transitions into a scene: ${TRANSITIONS.join(', ')}

## Layout ops (element_edit)
size, moveTo a slot, nudge {x, y} in percent, alignTo {target, edge: ${ALIGN_SIDES.join(', ')}}, stack {under, gap: ${Object.keys(GAP_WORDS).join(', ')}}, zOrder front, back, above:id, below:id.

## Characters
character_add {asset, slot, actions, tint?, mirror?}: asset is a name from \`assets://characters\` (added to the project on first use) or a project character imported with media_import from a folder holding info.json and an alpha WebM; slot character-left or character-right; actions in order, a name alone for one pass or {name, duration} in seconds (snapped to whole loops, so cuts land on loop boundaries; the last action fills the element; {name, finish: true} plays it to its end instead, like standing up after sit; {name: walk-across, from: left or right} first walks in from outside the frame, {name: walk-across, to: left or right} last walks out, no duration). tint (${COLOR_TOKENS.join(', ')} or hex, default brand) recolours the character's tint zone when it has one. A character made for one side is mirrored automatically in the other slot; mirror: true flips that. A picture placed in the same slot as a character is its prop (a chair behind it): it lines up when both have the same scale. Change a placed character with element_edit patch {actions, tint, mirror} or moveTo.

## Voice
voice_generate {text, voice, speed?, id?} makes an audio asset from a line of script (voices in \`assets://voices\`); place it with element_add {type: audio, asset: vo1}. Make one voice per scene and time the rest to it ("with vo1", "match vo1").
While a character is speaking, give it only actions it can speak in: ${SPEAKING_ACTIONS.join(', ')}. Never idle, and no other action, during its own dialogue.

## Conventions
- ids are short and stable: t1, logo, vo; the server assigns them when omitted
- check with layout_report or render_frame before rendering; render a draft before the final
- history undo reverts the last edit exactly

## Worked example
1. project_open {"path": "videos/launch", "create": {"name": "Launch"}}
2. element_add {"element": {"type": "text", "text": "Launch day", "role": "title", "placement": {"slot": "title-center"}, "animations": [{"type": "in", "preset": "slide-top", "split": {"by": "word", "stagger": 0.08}}]}}
3. element_add {"element": {"type": "text", "text": "Everything ships today", "role": "subtitle", "color": "muted", "timeline": {"start": "with t1 +0.5"}, "placement": {"slot": "lower-third"}}}
4. layout_report {} then render_frame {"t": 1, "overlay": true}
5. render_video {"quality": "draft"}
`
}

export function registerResources(server: McpServer, ctx: Context): void {
  server.registerResource(
    'scene-current',
    'scene://current',
    {
      title: 'Current scene',
      description: 'scene.json of the open project',
      mimeType: 'application/json',
    },
    async (uri) => {
      try {
        return json(uri.href, requireProject(ctx).scene)
      } catch (e) {
        return json(uri.href, { error: describeError(e) })
      }
    },
  )
  server.registerResource(
    'scene-resolved',
    'scene://resolved',
    {
      title: 'Resolved scene',
      description: 'Pixels and global times, what the renderer draws',
      mimeType: 'application/json',
    },
    async (uri) => {
      try {
        const p = requireProject(ctx)
        return json(uri.href, await ctx.host.resolve(p.scene, p.dir))
      } catch (e) {
        return json(uri.href, { error: describeError(e) })
      }
    },
  )
  server.registerResource(
    'style-guide',
    'style://guide',
    {
      title: 'Style guide',
      description: 'The vocabulary, slots, presets and a worked example',
      mimeType: 'text/markdown',
    },
    async (uri) => markdown(uri.href, styleGuide()),
  )
  for (const aspect of ['16:9', '9:16', '1:1'] as const) {
    server.registerResource(
      `slots-${aspect.replace(':', 'x')}`,
      `slots://${aspect}`,
      {
        title: `Slots ${aspect}`,
        description: `Slot boxes in percent of the ${aspect} frame`,
        mimeType: 'application/json',
      },
      async (uri) => json(uri.href, SLOT_TABLES[aspect]),
    )
  }
  server.registerResource(
    'presets-animations',
    'presets://animations',
    {
      title: 'Animation presets',
      description: 'Names, types, default durations',
      mimeType: 'application/json',
    },
    async (uri) => json(uri.href, animationPresets()),
  )
  server.registerResource(
    'presets-transitions',
    'presets://transitions',
    {
      title: 'Transitions',
      description: 'Names, default durations, WebGL need',
      mimeType: 'application/json',
    },
    async (uri) => json(uri.href, transitionPresets()),
  )
  server.registerResource(
    'assets-characters',
    'assets://characters',
    {
      title: 'Characters',
      description: 'The character catalogue: names, actions with lengths, tint, files',
      mimeType: 'application/json',
    },
    async (uri) => json(uri.href, catalogueSummary(listCharacters(ctx.charactersDir))),
  )
  server.registerResource(
    'assets-voices',
    'assets://voices',
    {
      title: 'Voices',
      description: 'Voices for voice_generate by provider: names, language, gender, style',
      mimeType: 'application/json',
    },
    async (uri) =>
      json(
        uri.href,
        ctx.voices.map(({ name, draftOnly, voices }) => ({ provider: name, draftOnly, voices })),
      ),
  )
}
