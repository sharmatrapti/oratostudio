import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { ASPECTS } from '@oratostudio/scene-schema'
import type { Context } from '../context.js'
import { guarded, ok } from '../errors.js'
import { snapshot } from '../history.js'
import { createProject, hasProject, openProject, summarize } from '../project.js'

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

export const projectOpenDescription = `Open a project folder, or create one. The server keeps one project open at a time; every other tool works on it.
Examples:
  User says: start a new video called Launch -> project_open {path: "videos/launch", create: {name: "Launch"}}
  User says: make it vertical for Shorts -> project_open {path: "videos/launch", create: {name: "Launch", aspect: "9:16"}}
  User says: open the launch video again -> project_open {path: "videos/launch"}`

export function registerProjectOpen(server: McpServer, ctx: Context): void {
  server.registerTool(
    'project_open',
    {
      title: 'Open or create a project',
      description: projectOpenDescription,
      inputSchema: projectOpenInput,
    },
    (args) =>
      guarded(async () => {
        let created = false
        let project
        if (!hasProject(args.path) && args.create) {
          project = createProject(args.path, args.create)
          snapshot(project.dir, project.scene, {
            tool: 'project_open',
            args,
            summary: `created project "${project.meta.name}"`,
          })
          created = true
        } else {
          project = openProject(args.path)
        }
        ctx.project = project
        return ok({ created, ...summarize(project) })
      }),
  )
}
