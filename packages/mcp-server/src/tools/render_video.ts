import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { renderVideo, type RenderQuality } from '@oratostudio/render-host'
import { nearest } from '@oratostudio/scene-schema'
import { requireProject, type Context } from '../context.js'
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

export const renderVideoDescription = `Render the open project to an MP4 under renders/. Draft is the quick check (480p); final is the deliverable. Returns the file path, the rung used, timings and an audio summary. Audio from audio elements, project tracks and videos with sound is mixed in; final renders are loudness-normalised to -23 LUFS, drafts are not.
Examples:
  User says: show me a quick render -> render_video {quality: "draft"}
  User says: export the final video -> render_video {quality: "final"}`

export function registerRenderVideo(server: McpServer, ctx: Context): void {
  server.registerTool(
    'render_video',
    {
      title: 'Render the video',
      description: renderVideoDescription,
      inputSchema: renderVideoInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const q = args.quality ?? 'draft'
        if (!(QUALITIES as readonly string[]).includes(q)) {
          const hint = nearest(q, QUALITIES, {})
          throw new ToolError(
            `quality: "${q}" is not a quality${hint ? `. Did you mean "${hint.value}"?` : '.'} Qualities: draft, final.`,
          )
        }
        const quality = q as RenderQuality
        const out = nextRenderPath(project.dir, quality)
        let result
        try {
          const session = await ctx.host.session(project.dir)
          const probe = await ctx.host.probe(project.dir)
          result = await renderVideo(session, {
            scene: project.scene,
            out,
            quality,
            probe,
            projectDir: project.dir,
            ...(args.rung !== undefined ? { rung: args.rung as 1 | 2 | 3 } : {}),
          })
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
