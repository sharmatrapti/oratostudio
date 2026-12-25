import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { ASPECTS } from '@oratostudio/scene-schema'
import { listCharacters, refreshCharacters } from '../characters.js'
import type { Context } from '../context.js'
import { description } from '../descriptions.js'
import { guarded, ok } from '../errors.js'
import { ensureBaseline, snapshot } from '../history.js'
import { word } from '../words.js'
import { createProject, hasProject, openProject, summarize, writeScene } from '../project.js'

export const projectOpenInput = {
  path: z
    .string()
    .describe('Project folder, absolute or relative to the server working directory.'),
  create: z
    .object({
      name: z.string().optional(),
      aspect: z
        .string()
        .optional()
        .describe(`One of ${ASPECTS.join(', ')}. Default 16:9.`),
      width: z.number().int().positive().optional(),
      height: z.number().int().positive().optional(),
      fps: z.number().int().positive().optional().describe('Default 30.'),
      background: z
        .string()
        .optional()
        .describe('A colour word (bg, brand, white, navy) or hex. Default bg.'),
      transparent: z.boolean().optional(),
      duration: z
        .number()
        .positive()
        .optional()
        .describe('Length of the first scene in seconds. Default 5.'),
    })
    .optional()
    .describe('Start a new project in the folder when it has no scene.json yet.'),
}

export function registerProjectOpen(server: McpServer, ctx: Context): void {
  server.registerTool(
    'project_open',
    {
      title: 'Open or create a project',
      description: description('project_open'),
      inputSchema: projectOpenInput,
    },
    (args) =>
      guarded(async () => {
        let created = false
        let project
        if (!hasProject(args.path) && args.create) {
          if (args.create.aspect !== undefined) {
            word('create.aspect', args.create.aspect, ASPECTS, 'aspect')
          }
          project = createProject(args.path, args.create)
          snapshot(project.dir, project.scene, {
            tool: 'project_open',
            args,
            summary: `created project "${project.meta.name}"`,
          })
          created = true
        } else {
          project = openProject(args.path)
          // The scene as opened is the first snapshot, so the first edit can be undone.
          // A hand-written scene.json is rewritten once in canonical form (defaults filled),
          // so scene.json and snapshot 1 are the same bytes.
          if (ensureBaseline(project.dir, project.scene)) writeScene(project.dir, project.scene)
        }
        // A character packed again since the project was made plays by its new timings.
        const fresh = created
          ? null
          : refreshCharacters(project.scene, listCharacters(ctx.charactersDir))
        if (fresh) {
          project = { ...project, scene: fresh.scene }
          writeScene(project.dir, project.scene)
          snapshot(project.dir, project.scene, {
            tool: 'project_open',
            args,
            summary: `updated ${fresh.names.join(', ')} to the current pack`,
          })
        }
        ctx.project = project
        return ok({
          created,
          ...summarize(project),
          ...(fresh ? { charactersUpdated: fresh.names } : {}),
        })
      }),
  )
}
