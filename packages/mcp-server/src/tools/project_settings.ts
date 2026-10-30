import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  ASPECTS,
  lintScene,
  setSettings,
  uniqueIssues,
  summarize as summarizeIssues,
} from '@oratostudio/scene-schema'
import { requireProject, type Context } from '../context.js'
import { description } from '../descriptions.js'
import { guarded, ok } from '../errors.js'
import { commit } from '../mutate.js'
import { word } from '../words.js'

export const projectSettingsInput = {
  aspect: z
    .string()
    .optional()
    .describe(`One of ${ASPECTS.join(', ')}.`),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  fps: z.number().int().positive().optional(),
  background: z.string().optional().describe('A colour word or hex.'),
  transparent: z.boolean().optional(),
  palette: z
    .object({
      brand: z.string().optional(),
      accent: z.string().optional(),
      fg: z.string().optional(),
      bg: z.string().optional(),
      muted: z.string().optional(),
    })
    .optional(),
}

export function registerProjectSettings(server: McpServer, ctx: Context): void {
  server.registerTool(
    'project_settings',
    {
      title: 'Change project settings',
      description: description('project_settings'),
      inputSchema: projectSettingsInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const patch: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(args)) if (v !== undefined) patch[k] = v
        if (Object.keys(patch).length === 0) {
          throw new Error(
            'settings: nothing to change. Give aspect, width, height, fps, background, transparent or palette.',
          )
        }
        if (patch.aspect !== undefined) word('aspect', patch.aspect, ASPECTS, 'aspect')
        const before = project.scene.settings.aspect
        const scene = setSettings(project.scene, patch)
        const { resolved, history } = await commit(ctx, project, scene, {
          tool: 'project_settings',
          args,
          summary: `settings: ${Object.keys(patch).join(', ')}`,
        })
        const aspectChanged = scene.settings.aspect !== before
        const issues = aspectChanged ? uniqueIssues(lintScene(resolved)) : null
        return ok({
          settings: resolved.settings,
          duration: resolved.duration,
          ...(issues ? { layout: { issues, summary: summarizeIssues(issues) } } : {}),
          history,
        })
      }),
  )
}
