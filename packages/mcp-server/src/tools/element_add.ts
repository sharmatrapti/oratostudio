import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  ELEMENT_TYPES,
  SIZE_WORDS,
  SLOT_NAMES,
  TEXT_ROLES,
  nearest,
  parseScene,
  resolveScene,
  type Scene,
} from '@oratostudio/scene-schema'
import { requireProject, type Context } from '../context.js'
import { guarded, ok, ToolError } from '../errors.js'
import { snapshot } from '../history.js'
import { writeScene } from '../project.js'

export const elementAddInput = {
  scene: z.string().optional().describe('Scene id. Default: the first scene.'),
  element: z
    .object({
      type: z.string().describe(`One of ${ELEMENT_TYPES.join(', ')}.`),
      id: z.string().optional().describe('Short stable id like t1 or logo. Assigned when omitted.'),
    })
    .passthrough()
    .describe(
      'The element. Common fields: timeline {start, duration} (default start 0, duration "until end"), placement {slot, align?, nudge?, scale?} or {x, y, width?, height?}. ' +
        `Text: text, role (${TEXT_ROLES.join(', ')}), size (${SIZE_WORDS.join(', ')} or px), color, font, weight, alignText, maxLines. ` +
        'Image and video: asset, fit (cover, contain). Shape: shape (rect, rounded), fill. Audio: asset, volume, fadeIn, fadeOut.',
    ),
}

export const elementAddDescription = `Add one element to a scene. Words are first-class: slots (${SLOT_NAMES.join(', ')}), size words, colour tokens (brand, accent, fg, bg, muted) and timing words ("after t1", "with t1 +0.5", "until end"). Pixels are an escape hatch.
Examples:
  User says: add a title saying Hello in the centre -> element_add {element: {type: "text", text: "Hello", role: "title", placement: {slot: "title-center"}}}
  User says: put a subtitle under it, muted, from 1 s -> element_add {element: {type: "text", text: "A small studio", role: "subtitle", color: "muted", timeline: {start: 1}, placement: {slot: "lower-third"}}}
  User says: logo top left -> element_add {element: {type: "image", asset: "logo", placement: {slot: "corner-tl"}}}`

const ID_PREFIX: Record<string, string> = {
  text: 't',
  image: 'img',
  shape: 'sh',
  video: 'v',
  audio: 'a',
  character2d: 'c',
  captions: 'cap',
}

export function allIds(scene: Scene): Set<string> {
  const ids = new Set<string>()
  for (const s of scene.scenes) for (const e of s.elements) ids.add(e.id)
  for (const a of scene.audio) ids.add(a.id)
  for (const a of scene.assets) ids.add(a.id)
  return ids
}

export function nextId(scene: Scene, type: string): string {
  const prefix = ID_PREFIX[type] ?? 'e'
  const taken = allIds(scene)
  for (let n = 1; ; n++) {
    const id = `${prefix}${n}`
    if (!taken.has(id)) return id
  }
}

/** Rewrite `scenes[i].elements[j].x` to `element.x` in validation messages. */
function rewritePaths(errors: string[], sceneIndex: number, elementIndex: number): string[] {
  const prefix = `scenes[${sceneIndex}].elements[${elementIndex}]`
  return errors.map((e) => (e.startsWith(prefix) ? `element${e.slice(prefix.length)}` : e))
}

/**
 * Pure core of element_add: returns the new scene and the element's id, or throws a ToolError
 * whose text names the field, the problem and the nearest valid value.
 */
export function addElement(
  scene: Scene,
  sceneId: string | undefined,
  element: Record<string, unknown>,
): { scene: Scene; id: string; sceneId: string } {
  const sceneIds = scene.scenes.map((s) => s.id)
  const sectionIndex = sceneId === undefined ? 0 : sceneIds.indexOf(sceneId)
  if (sectionIndex < 0) {
    const hint = nearest(sceneId!, sceneIds, {})
    throw new ToolError(
      `scene: "${sceneId}" is not a scene id${hint ? `. Did you mean "${hint.value}"?` : '.'} Scenes: ${sceneIds.join(', ')}.`,
    )
  }
  const type = String(element.type ?? '')
  if (!(ELEMENT_TYPES as readonly string[]).includes(type)) {
    const hint = nearest(type, ELEMENT_TYPES, {})
    throw new ToolError(
      `element.type: "${type}" is not an element type${hint ? `. Did you mean "${hint.value}"?` : '.'} Types: ${ELEMENT_TYPES.join(', ')}.`,
    )
  }
  const id = typeof element.id === 'string' && element.id ? element.id : nextId(scene, type)
  if (allIds(scene).has(id)) {
    throw new ToolError(`element.id: "${id}" is already used. Omit id to have one assigned.`)
  }
  const withDefaults: Record<string, unknown> = {
    timeline: { start: 0, duration: 'until end' },
    ...element,
    id,
  }
  if (type !== 'audio' && type !== 'captions' && withDefaults.placement === undefined) {
    throw new ToolError(
      `element.placement: required. Give a slot ({slot: "title-center"}; slots: ${SLOT_NAMES.join(', ')}) or x and y.`,
    )
  }

  const next = structuredClone(scene) as unknown as { scenes: Array<{ elements: unknown[] }> }
  next.scenes[sectionIndex]!.elements.push(withDefaults)
  const parsed = parseScene(next)
  if (!parsed.ok) {
    const elementIndex = scene.scenes[sectionIndex]!.elements.length
    throw new ToolError(rewritePaths(parsed.errors, sectionIndex, elementIndex).join('\n'))
  }
  // Resolve now so timing references and auto durations fail here, not at render time.
  resolveScene(parsed.scene)
  return { scene: parsed.scene, id, sceneId: sceneIds[sectionIndex]! }
}

export function registerElementAdd(server: McpServer, ctx: Context): void {
  server.registerTool(
    'element_add',
    { title: 'Add an element', description: elementAddDescription, inputSchema: elementAddInput },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const { scene, id, sceneId } = addElement(project.scene, args.scene, args.element)
        writeScene(project.dir, scene)
        project.scene = scene
        const n = snapshot(project.dir, scene, {
          tool: 'element_add',
          args,
          summary: `added ${args.element.type} "${id}" to ${sceneId}`,
        })
        const resolved = resolveScene(scene)
        const el = resolved.scenes.flatMap((s) => s.elements).find((e) => e.id === id)
        return ok({
          id,
          scene: sceneId,
          type: args.element.type,
          ...(el
            ? {
                slot: el.slot,
                box: el.box,
                start: el.start,
                end: el.end,
                ...(el.text
                  ? {
                      text: {
                        fontSize: el.text.fontSize,
                        lines: el.text.lines,
                        overflow: el.text.overflow,
                      },
                    }
                  : {}),
              }
            : {}),
          history: n,
        })
      }),
  )
}
