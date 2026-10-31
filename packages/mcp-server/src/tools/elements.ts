import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  ALIGN_SIDES,
  GAP_WORDS,
  RELATIVE_SIZE_WORDS,
  ResolveError,
  SceneValidationError,
  SIZE_WORDS,
  SLOT_NAMES,
  SYNONYMS,
  alignTo,
  findElement,
  moveTo,
  nudge,
  patchElement,
  removeElement,
  resize,
  stack,
  validateScene,
  type GapWord,
  type Scene,
  type SizeChange,
} from '@oratostudio/scene-schema'
import { requireProject, type Context } from '../context.js'
import { description } from '../descriptions.js'
import { guarded, ok, ToolError } from '../errors.js'
import { commit, elementSummary } from '../mutate.js'
import { knownId, word } from '../words.js'

// element_edit and element_remove (spec 6.1). Relative ops run through the schema ops
// (scene-schema/src/layout/ops.ts), so they persist as words and percentages.

export const elementEditInput = {
  id: z.string().describe('The element id.'),
  patch: z
    .record(z.unknown())
    .optional()
    .describe('Fields to change; objects merge, null clears a field.'),
  size: z
    .union([z.string(), z.number()])
    .optional()
    .describe(`larger, smaller, ${SIZE_WORDS.join(', ')} or px.`),
  moveTo: z.string().optional().describe('A slot.'),
  nudge: z
    .object({
      x: z.union([z.string(), z.number()]).optional(),
      y: z.union([z.string(), z.number()]).optional(),
    })
    .optional()
    .describe('Percent of the frame, e.g. {"x": "-2%"}.'),
  alignTo: z
    .object({ target: z.string(), edge: z.string() })
    .optional()
    .describe(`target: an element id or "frame"; edge: ${ALIGN_SIDES.join(', ')}.`),
  stack: z
    .object({ under: z.string(), gap: z.string().optional() })
    .optional()
    .describe(
      `Lay this element under another; gap ${Object.keys(GAP_WORDS).join(', ')} or a percentage.`,
    ),
  zOrder: z.string().optional().describe('front, back, "above:id" or "below:id".'),
}

export const elementRemoveInput = { id: z.string() }

const SLOT_WORDS = [...SLOT_NAMES]

function elementIds(scene: Scene): string[] {
  return scene.scenes.flatMap((s) => s.elements.map((e) => e.id))
}

/** Slot word, with the vocabulary's synonyms (bottom -> lower-third). */
export function slotWord(field: string, value: string): (typeof SLOT_NAMES)[number] {
  const syn = SYNONYMS[value.trim().toLowerCase()]
  if (syn && (SLOT_WORDS as string[]).includes(syn)) return syn as (typeof SLOT_NAMES)[number]
  return word(field, value, SLOT_NAMES, 'slot')
}

/** Rewrite `scenes[i].elements[j]` in validation messages to `patch` for the edited element. */
function rewrite(e: unknown, scene: Scene, id: string): unknown {
  if (!(e instanceof SceneValidationError)) return e
  const { sceneIndex, index } = findElement(scene, id)
  const prefix = `scenes[${sceneIndex}].elements[${index}]`
  return new ToolError(
    e.errors.map((m) => (m.startsWith(prefix) ? `patch${m.slice(prefix.length)}` : m)).join('\n'),
  )
}

function reorder(scene: Scene, id: string, order: string): Scene {
  const next = structuredClone(scene)
  const { sceneIndex, index } = findElement(next, id)
  const list = next.scenes[sceneIndex]!.elements
  const [el] = list.splice(index, 1)
  const ids = list.map((e) => e.id)
  if (order === 'front') list.push(el!)
  else if (order === 'back') list.unshift(el!)
  else {
    const m = /^(above|below):(.+)$/.exec(order)
    if (!m)
      throw new ToolError(
        `zOrder: "${order}" is not a z-order. Use front, back, "above:id" or "below:id".`,
      )
    const other = knownId('zOrder', m[2], ids, 'element in the same scene')
    const at = list.findIndex((e) => e.id === other)
    list.splice(m[1] === 'above' ? at + 1 : at, 0, el!)
  }
  return validateScene(next)
}

export function registerElementTools(server: McpServer, ctx: Context): void {
  server.registerTool(
    'element_edit',
    {
      title: 'Change an element',
      description: description('element_edit'),
      inputSchema: elementEditInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const ids = elementIds(project.scene)
        const id = knownId('id', args.id, ids, 'element')
        let scene = project.scene
        const done: string[] = []
        try {
          if (args.patch) {
            scene = patchElement(scene, id, args.patch)
            done.push(`patched ${Object.keys(args.patch).join(', ')}`)
          }
          if (args.moveTo !== undefined) {
            const slot = slotWord('moveTo', args.moveTo)
            scene = moveTo(scene, id, slot)
            done.push(`moved to ${slot}`)
          }
          if (args.size !== undefined) {
            const size: SizeChange =
              typeof args.size === 'number'
                ? args.size
                : word('size', args.size, [...RELATIVE_SIZE_WORDS, ...SIZE_WORDS], 'size')
            scene = resize(scene, id, size)
            done.push(`size ${args.size}`)
          }
          if (args.nudge) {
            scene = nudge(scene, id, {
              ...(args.nudge.x !== undefined ? { x: args.nudge.x } : {}),
              ...(args.nudge.y !== undefined ? { y: args.nudge.y } : {}),
            })
            done.push('nudged')
          }
          if (args.alignTo) {
            const target =
              args.alignTo.target === 'frame'
                ? 'frame'
                : knownId(
                    'alignTo.target',
                    args.alignTo.target,
                    ids.filter((x) => x !== id),
                    'element',
                  )
            const edge = word('alignTo.edge', args.alignTo.edge, ALIGN_SIDES, 'edge')
            scene = alignTo(scene, id, target, edge)
            done.push(`aligned ${edge} to ${target}`)
          }
          if (args.stack) {
            const under = knownId(
              'stack.under',
              args.stack.under,
              ids.filter((x) => x !== id),
              'element',
            )
            const gap = args.stack.gap
            if (gap !== undefined && !/^-?\d+(\.\d+)?%$/.test(gap)) {
              word('stack.gap', gap, Object.keys(GAP_WORDS), 'gap')
            }
            const parent = findElement(scene, under).el
            const existing =
              parent.type !== 'audio' && parent.type !== 'captions'
                ? parent.placement.stack
                : undefined
            const children = [...(existing?.with ?? []).filter((c) => c !== id), id]
            scene = stack(scene, under, children, (gap ?? existing?.gap ?? 'small') as GapWord)
            done.push(`stacked under ${under}`)
          }
          if (args.zOrder !== undefined) {
            scene = reorder(scene, id, args.zOrder)
            done.push(`z-order ${args.zOrder}`)
          }
        } catch (e) {
          throw rewrite(e, project.scene, id)
        }
        if (done.length === 0) {
          throw new ToolError(
            'element_edit: nothing to change. Give patch, size, moveTo, nudge, alignTo, stack or zOrder.',
          )
        }
        const { resolved, history } = await commit(ctx, project, scene, {
          tool: 'element_edit',
          args,
          summary: `"${id}": ${done.join(', ')}`,
        })
        return ok({ ...elementSummary(resolved, id), changed: done, history })
      }),
  )

  server.registerTool(
    'element_remove',
    {
      title: 'Remove an element',
      description: description('element_remove'),
      inputSchema: elementRemoveInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const scene = project.scene
        const audioIds = scene.audio.map((a) => a.id)
        const id = knownId(
          'id',
          args.id,
          [...elementIds(scene), ...audioIds],
          'element or audio track',
        )
        let next: Scene
        try {
          if (audioIds.includes(id)) {
            const copy = structuredClone(scene)
            copy.audio = copy.audio.filter((a) => a.id !== id)
            next = validateScene(copy)
          } else {
            next = removeElement(scene, id)
          }
          const { resolved, history } = await commit(ctx, project, next, {
            tool: 'element_remove',
            args,
            summary: `removed "${id}"`,
          })
          return ok({ removed: id, videoDuration: resolved.duration, history })
        } catch (e) {
          if (e instanceof ResolveError || e instanceof SceneValidationError) {
            const why = e instanceof SceneValidationError ? e.errors.join('; ') : e.message
            throw new ToolError(
              `id: "${id}" cannot be removed while other elements depend on it (${why}). Change their timing first.`,
            )
          }
          throw e
        }
      }),
  )
}
