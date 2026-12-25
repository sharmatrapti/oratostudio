import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { COLOR_TOKENS, nearest, type Scene } from '@oratostudio/scene-schema'
import { catalogueAsset, isUsable, listCharacters, type CatalogueEntry } from '../characters.js'
import { requireProject, type Context } from '../context.js'
import { description } from '../descriptions.js'
import { guarded, ok, ToolError } from '../errors.js'
import { commit, elementSummary } from '../mutate.js'
import { addElement } from './element_add.js'
import { slotWord } from './elements.js'

// character_add (spec 6.1): sugar over element_add for a character2d element, with a tighter
// description because models pick tools by name. `asset` may name a catalogue character
// (assets://characters), which is added to the project's assets on first use.

const ActionArg = z.union([
  z.string(),
  z.object({
    name: z.string(),
    duration: z.union([z.number().positive(), z.literal('auto')]).optional(),
    finish: z.boolean().optional(),
    from: z.enum(['left', 'right']).optional(),
    to: z.enum(['left', 'right']).optional(),
  }),
])

export const characterAddInput = {
  scene: z.string().optional().describe('Scene id. Default: the first scene.'),
  asset: z
    .string()
    .describe(
      'The character: a character asset of the project, or a name from assets://characters (added to the project on first use).',
    ),
  slot: z
    .string()
    .optional()
    .describe('character-left (default) or character-right; any slot is accepted.'),
  actions: z
    .array(ActionArg)
    .min(1)
    .describe(
      'In order. A name alone plays one pass (intro, one loop, exit); {name, duration} in seconds snaps to whole loops so every cut lands on a loop boundary; the last action fills the element. finish: true plays an action to its end (sit, then stand up again). An action marked crosses in assets://characters walks across the frame: from (first action) walks in from that side to her slot, to (last action) walks out; the distance sets its length.',
    ),
  mirror: z
    .boolean()
    .optional()
    .describe(
      'Flip horizontally. A character made for one side is mirrored automatically in the other slot; this flips that result.',
    ),
  lipsync: z
    .string()
    .optional()
    .describe(
      'The id of the audio element the character speaks: the mouth moves while that voice is heard. Only actions marked speaks in assets://characters are accepted.',
    ),
  tint: z
    .string()
    .optional()
    .describe(
      `Colour for the character's tint zone: ${COLOR_TOKENS.join(', ')} or hex. Default brand. Ignored for a character without a tint mask.`,
    ),
  timeline: z
    .object({
      start: z.union([z.string(), z.number()]).optional(),
      duration: z.union([z.string(), z.number()]).optional(),
    })
    .optional()
    .describe('Seconds or timing words ("after t1", "with vo1", "until end", "match vo1").'),
  id: z.string().optional().describe('Element id. Assigned when omitted (c1, c2, ...).'),
}

type CharacterAddArgs = z.infer<z.ZodObject<typeof characterAddInput>>

function article(s: string): string {
  return /^[aeiou]/i.test(s) ? 'an' : 'a'
}

/**
 * Pure core: the scene with the character (and, for a catalogue name, its asset) added, or a
 * ToolError naming the field, the problem and the nearest character or action.
 */
export function addCharacter(
  scene: Scene,
  args: CharacterAddArgs,
  catalogue: CatalogueEntry[],
): { scene: Scene; id: string; sceneId: string; assetAdded: boolean } {
  const projectCharacters = scene.assets.filter((a) => a.kind === 'character2d').map((a) => a.id)
  const existing = scene.assets.find((a) => a.id === args.asset)
  let next = scene
  let assetAdded = false
  const choices = () => {
    const names = [
      ...projectCharacters.map((n) => `${n} (project)`),
      ...catalogue.map((c) => `${c.name} (catalogue)`),
    ]
    return names.length ? ` Characters: ${names.join(', ')}.` : ' There are no characters yet.'
  }
  if (existing) {
    if (existing.kind !== 'character2d') {
      throw new ToolError(
        `asset: "${args.asset}" is ${article(existing.kind)} ${existing.kind}, not a character.${choices()}`,
      )
    }
  } else {
    const entry = catalogue.find((c) => c.name === args.asset)
    if (entry && isUsable(entry)) {
      next = structuredClone(scene)
      next.assets.push(catalogueAsset(entry))
      assetAdded = true
    } else if (entry) {
      throw new ToolError(
        `asset: "${args.asset}" is in the catalogue but its folder cannot be used: ${entry.errors.join('; ')}.`,
      )
    } else {
      const hint = nearest(args.asset, [...projectCharacters, ...catalogue.map((c) => c.name)], {})
      throw new ToolError(
        `asset: "${args.asset}" is not a character.${hint ? ` Did you mean "${hint.value}"?` : ''}${choices()} Import a folder with info.json through media_import, or pick a name from assets://characters.`,
      )
    }
  }

  const slot = slotWord('slot', args.slot ?? 'character-left')
  const actions = args.actions.map((a) => (typeof a === 'string' ? { name: a } : a))
  const element: Record<string, unknown> = {
    type: 'character2d',
    asset: args.asset,
    actions,
    placement: { slot },
    ...(args.id !== undefined ? { id: args.id } : {}),
    ...(args.mirror !== undefined ? { mirror: args.mirror } : {}),
    ...(args.lipsync !== undefined ? { lipsync: args.lipsync } : {}),
    ...(args.tint !== undefined ? { tint: args.tint } : {}),
  }
  if (args.timeline) {
    element.timeline = { start: 0, duration: 'until end', ...args.timeline }
  }
  try {
    const r = addElement(next, args.scene, element)
    return { ...r, assetAdded }
  } catch (e) {
    if (e instanceof ToolError) {
      // The fields are this tool's own: element.actions[1].name -> actions[1].name.
      throw new ToolError(
        e.message.replace(/^element\.placement\.slot/gm, 'slot').replace(/^element\./gm, ''),
      )
    }
    throw e
  }
}

export function registerCharacterAdd(server: McpServer, ctx: Context): void {
  server.registerTool(
    'character_add',
    {
      title: 'Add a character',
      description: description('character_add'),
      inputSchema: characterAddInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const { scene, id, sceneId, assetAdded } = addCharacter(
          project.scene,
          args,
          listCharacters(ctx.charactersDir),
        )
        const { resolved, history } = await commit(ctx, project, scene, {
          tool: 'character_add',
          args,
          summary: `added character "${id}" (${args.asset}) to ${sceneId}${assetAdded ? ', asset added from the catalogue' : ''}`,
        })
        return ok({
          ...elementSummary(resolved, id),
          scene: sceneId,
          asset: args.asset,
          assetAdded,
          history,
        })
      }),
  )
}
