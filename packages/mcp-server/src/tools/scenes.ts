import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { TRANSITIONS, mergePatch, parseScene, type Scene } from '@oratostudio/scene-schema'
import { requireProject, type Context } from '../context.js'
import { description } from '../descriptions.js'
import { guarded, ok, ToolError } from '../errors.js'
import { commit } from '../mutate.js'
import { knownId, word } from '../words.js'

// scene_add and scene_edit (spec 6.1): sections of the video, their order, length, background
// and incoming transition. Element ids stay unique across the project.

const transitionSchema = z
  .object({
    name: z.string().describe(`One of ${TRANSITIONS.join(', ')}.`),
    duration: z.number().positive().describe('Seconds of overlap with the previous scene.'),
  })
  .describe('How the previous scene hands over to this one.')

export const sceneAddInput = {
  id: z.string().optional().describe('Short id like s2. Assigned when omitted.'),
  name: z.string().optional(),
  duration: z
    .union([z.number().positive(), z.literal('auto')])
    .optional()
    .describe('Seconds or "auto". Default 5.'),
  after: z.string().optional().describe('Scene id to insert after. Default: at the end.'),
  transitionIn: transitionSchema.optional(),
  background: z.string().optional(),
}

export const sceneEditInput = {
  id: z.string(),
  name: z.string().nullable().optional(),
  duration: z.union([z.number().positive(), z.literal('auto')]).optional(),
  transitionIn: transitionSchema.nullable().optional(),
  background: z.string().nullable().optional(),
  move: z.object({ after: z.string().describe('A scene id, or "start".') }).optional(),
  remove: z.boolean().optional(),
}

function sceneIds(scene: Scene): string[] {
  return scene.scenes.map((s) => s.id)
}

function checkTransition(field: string, t: { name: string } | null | undefined): void {
  if (t) word(`${field}.name`, t.name, TRANSITIONS, 'transition')
}

/** Validate a changed scene list, naming the scene field when something is wrong. */
function validated(next: unknown, index: number): Scene {
  const parsed = parseScene(next)
  if (!parsed.ok) {
    const prefix = `scenes[${index}]`
    throw new ToolError(
      parsed.errors
        .map((e) => (e.startsWith(prefix) ? `scene${e.slice(prefix.length)}` : e))
        .join('\n'),
    )
  }
  return parsed.scene
}

function summaryOf(resolved: Awaited<ReturnType<Context['host']['resolve']>>, id: string) {
  const s = resolved.scenes.find((x) => x.id === id)
  return {
    id,
    order: resolved.scenes.map((x) => x.id),
    ...(s ? { index: s.index, start: s.start, end: s.end, duration: s.duration } : {}),
    videoDuration: resolved.duration,
  }
}

export function registerSceneTools(server: McpServer, ctx: Context): void {
  server.registerTool(
    'scene_add',
    { title: 'Add a scene', description: description('scene_add'), inputSchema: sceneAddInput },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const scene = project.scene
        const ids = sceneIds(scene)
        checkTransition('transitionIn', args.transitionIn)
        let at = scene.scenes.length
        if (args.after !== undefined)
          at = ids.indexOf(knownId('after', args.after, ids, 'scene')) + 1
        let id = args.id
        if (id === undefined) {
          for (let n = scene.scenes.length + 1; ; n++) {
            if (!ids.includes(`s${n}`)) {
              id = `s${n}`
              break
            }
          }
        } else if (ids.includes(id)) {
          throw new ToolError(`id: "${id}" is already a scene. Omit id to have one assigned.`)
        }
        const section: Record<string, unknown> = {
          id,
          duration: args.duration ?? 5,
          elements: [],
        }
        if (args.name !== undefined) section.name = args.name
        if (args.transitionIn) section.transitionIn = args.transitionIn
        if (args.background !== undefined) section.background = args.background
        const next = structuredClone(scene) as unknown as { scenes: unknown[] }
        next.scenes.splice(at, 0, section)
        const updated = validated(next, at)
        const { resolved, history } = await commit(ctx, project, updated, {
          tool: 'scene_add',
          args,
          summary: `added scene "${id}"${args.after ? ` after ${args.after}` : ''}`,
        })
        return ok({ ...summaryOf(resolved, id!), history })
      }),
  )

  server.registerTool(
    'scene_edit',
    {
      title: 'Change a scene',
      description: description('scene_edit'),
      inputSchema: sceneEditInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const scene = project.scene
        const ids = sceneIds(scene)
        const id = knownId('id', args.id, ids, 'scene')
        checkTransition('transitionIn', args.transitionIn)
        const next = structuredClone(scene) as unknown as { scenes: Record<string, unknown>[] }
        let index = ids.indexOf(id)
        let summary: string
        if (args.remove) {
          if (scene.scenes.length === 1) {
            throw new ToolError(
              'remove: a project needs at least one scene. Add another scene first.',
            )
          }
          next.scenes.splice(index, 1)
          index = Math.max(0, index - 1)
          summary = `removed scene "${id}"`
        } else {
          const patch: Record<string, unknown> = {}
          for (const k of ['name', 'duration', 'transitionIn', 'background'] as const) {
            if (args[k] !== undefined) patch[k] = args[k]
          }
          next.scenes[index] = mergePatch(next.scenes[index], patch) as Record<string, unknown>
          const changes = Object.keys(patch)
          if (args.move) {
            const after = args.move.after
            const [moved] = next.scenes.splice(index, 1)
            if (after === 'start') index = 0
            else {
              const target = knownId(
                'move.after',
                after,
                ids.filter((x) => x !== id),
                'scene',
              )
              index = next.scenes.findIndex((s) => s.id === target) + 1
            }
            next.scenes.splice(index, 0, moved!)
            changes.push(`moved after ${after}`)
          }
          if (changes.length === 0) {
            throw new ToolError(
              'scene_edit: nothing to change. Give name, duration, transitionIn, background, move or remove.',
            )
          }
          summary = `scene "${id}": ${changes.join(', ')}`
        }
        let updated: Scene
        try {
          updated = validated(next, index)
        } catch (e) {
          if (args.remove && e instanceof ToolError) {
            throw new ToolError(`remove: scene "${id}" cannot go: ${e.message}`)
          }
          throw e
        }
        const { resolved, history } = await commit(ctx, project, updated, {
          tool: 'scene_edit',
          args,
          summary,
        })
        return ok({
          ...(args.remove
            ? {
                removed: id,
                order: resolved.scenes.map((s) => s.id),
                videoDuration: resolved.duration,
              }
            : summaryOf(resolved, id)),
          history,
        })
      }),
  )
}
