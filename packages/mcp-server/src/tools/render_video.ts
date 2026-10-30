import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { renderVideo, type RenderQuality } from '@oratostudio/render-host'
import { requireProject, type Context } from '../context.js'
import { untilCrash } from '../host.js'
import { word } from '../words.js'
import { description } from '../descriptions.js'
import { guarded, ok, ToolError } from '../errors.js'
import { nextRenderPath, writeMeta } from '../project.js'

const QUALITIES = ['draft', 'final'] as const

export const renderVideoInput = {
  quality: z
    .string()
    .optional()
    .describe('draft (480p, fast, the default) or final (project size and bitrate).'),
  rung: z
    .number()
    .int()
    .min(1)
    .max(3)
    .optional()
    .describe(
      'Force one rung of the encode ladder (1 hardware WebCodecs, 2 software WebCodecs, 3 ffmpeg). Debugging only.',
    ),
}

export function registerRenderVideo(server: McpServer, ctx: Context): void {
  server.registerTool(
    'render_video',
    {
      title: 'Render the video',
      description: description('render_video'),
      inputSchema: renderVideoInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const quality = word(
          'quality',
          args.quality ?? 'draft',
          QUALITIES,
          'quality',
        ) as RenderQuality
        const out = nextRenderPath(project.dir, quality)
        let result
        try {
          const session = await ctx.host.session(project.dir)
          const probe = await ctx.host.probe(project.dir)
          result = await untilCrash(
            session,
            renderVideo(session, {
              scene: project.scene,
              out,
              quality,
              probe,
              projectDir: project.dir,
              ...(args.rung !== undefined ? { rung: args.rung as 1 | 2 | 3 } : {}),
            }),
          )
        } catch (e) {
          // The page or browser may be gone; relaunch on the next call (spec 6.4).
          await ctx.host.discard()
          throw new ToolError(
            `render failed: ${e instanceof Error ? e.message : String(e)}. The browser will be relaunched on the next call.`,
          )
        }
        const { outcome } = result
        if (!outcome.ok) {
          throw new ToolError(`render failed on every rung:\n${result.warnings.join('\n')}`)
        }
        const renderSeconds = Math.round(outcome.ms) / 1000
        project.meta.lastRender = {
          path: result.file,
          quality,
          durationSeconds: result.duration,
          at: new Date().toISOString(),
        }
        writeMeta(project.dir, project.meta)
        return ok({
          path: result.file,
          quality,
          width: result.width,
          height: result.height,
          fps: result.fps,
          frames: outcome.frames,
          duration: result.duration,
          renderSeconds,
          realtimeFactor: Number((result.duration / renderSeconds).toFixed(2)),
          rung: outcome.rung,
          detail: outcome.detail,
          audio: result.audio,
          warnings: result.warnings,
        })
      }),
  )
}
