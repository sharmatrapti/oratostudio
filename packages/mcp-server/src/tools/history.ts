import { join } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { requireProject, type Context } from '../context.js'
import { description } from '../descriptions.js'
import { guarded, ok, ToolError } from '../errors.js'
import { cursor, listHistory, moveCursor } from '../history.js'
import { FILES, summarize, writeAtomic } from '../project.js'
import { word } from '../words.js'

export const historyInput = {
  action: z.string().describe('list, undo or redo.'),
  steps: z.number().int().optional().describe('How many steps, default 1.'),
}

const ACTIONS = ['list', 'undo', 'redo'] as const

export function registerHistory(server: McpServer, ctx: Context): void {
  server.registerTool(
    'history',
    {
      title: 'Undo, redo, or list edits',
      description: description('history'),
      inputSchema: historyInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const action = word('action', args.action, ACTIONS, 'history action')
        if (action === 'list') {
          const at = cursor(project.dir)
          return ok({
            at,
            entries: listHistory(project.dir).map((e) => ({
              n: e.n,
              tool: e.tool,
              summary: e.summary,
              at: e.at,
              ...(e.n === at ? { current: true } : {}),
            })),
          })
        }
        const steps = args.steps ?? 1
        if (!Number.isInteger(steps) || steps < 1) {
          throw new ToolError(`steps: ${steps} is not a positive whole number. Nearest: 1.`)
        }
        let moved
        try {
          moved = moveCursor(project.dir, action === 'undo' ? -steps : steps)
        } catch (e) {
          throw new ToolError(e instanceof Error ? e.message : String(e))
        }
        // Byte for byte the snapshot (spec: undo restores exact snapshots).
        writeAtomic(join(project.dir, FILES.scene), moved.text)
        project.scene = moved.scene
        return ok({
          action,
          at: moved.n,
          state: moved.entry.summary,
          project: summarize(project),
        })
      }),
  )
}
