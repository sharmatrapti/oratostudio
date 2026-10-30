import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ALIGN_SIDES,
  ANIMATION_TYPES,
  ASPECTS,
  COLOR_TOKENS,
  ELEMENT_TYPES,
  GAP_WORDS,
  IN_OUT_PRESETS,
  LOOP_PRESETS,
  SIZE_WORDS,
  SLOT_NAMES,
  TEXT_ROLES,
  TRANSITIONS,
} from '@oratostudio/scene-schema'

// Tool descriptions (spec 6.3) live in packages/mcp-server/tools/<tool>.md: a heading, one
// sentence of purpose, the vocabulary, and examples written as
//   - User says: make the title bigger -> element_edit {"id": "title", "size": "larger"}
// `{{slots}}`-style placeholders are filled from the schema so word lists never drift. The
// contract tests parse the same examples and execute them.

/** packages/mcp-server/tools, from src/ (tests) and dist/ (the built server) alike. */
export const toolsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'tools')

export const PLACEHOLDERS: Record<string, string> = {
  slots: SLOT_NAMES.join(', '),
  sizes: SIZE_WORDS.join(', '),
  colors: COLOR_TOKENS.join(', '),
  aspects: ASPECTS.join(', '),
  elementTypes: ELEMENT_TYPES.join(', '),
  roles: TEXT_ROLES.join(', '),
  animationTypes: ANIMATION_TYPES.join(', '),
  inPresets: [...new Set(IN_OUT_PRESETS.map((p) => p.replace(/-(back|bounce|elastic)$/, '')))].join(
    ', ',
  ),
  loopPresets: LOOP_PRESETS.join(', '),
  transitions: TRANSITIONS.join(', '),
  alignSides: ALIGN_SIDES.join(', '),
  gaps: Object.keys(GAP_WORDS).join(', '),
}

function source(tool: string): string {
  return readFileSync(join(toolsDir, `${tool}.md`), 'utf8').replace(/\r\n/g, '\n')
}

function fill(text: string): string {
  return text.replace(/\{\{(\w+)\}\}/g, (m, key: string) => {
    const v = PLACEHOLDERS[key]
    if (v === undefined) throw new Error(`unknown placeholder ${m} in a tool description`)
    return v
  })
}

/** The description sent to the client: the markdown without its heading. */
export function description(tool: string): string {
  return fill(source(tool))
    .replace(/^#.*\n+/, '')
    .trim()
}

export interface Example {
  says: string
  tool: string
  args: Record<string, unknown>
}

const EXAMPLE = /^- User says: (.+?) -> (\w+) (\{.*\})\s*$/

/** The examples of a description, parsed (the JSON must be strict JSON). */
export function examples(tool: string): Example[] {
  return fill(source(tool))
    .split('\n')
    .map((line) => EXAMPLE.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ says: m[1]!, tool: m[2]!, args: JSON.parse(m[3]!) as Record<string, unknown> }))
}
