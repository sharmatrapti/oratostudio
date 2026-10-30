import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { previewFrame, previewSheet, type RenderSession } from '@oratostudio/render-host'
import {
  lint,
  lintScene,
  sampleTimes,
  sectionAt,
  summarize,
  uniqueIssues,
  type ResolvedScene,
} from '@oratostudio/scene-schema'
import { requireProject, type Context } from '../context.js'
import { untilCrash } from '../host.js'
import { description } from '../descriptions.js'
import { guarded, ok, ToolError } from '../errors.js'
import { knownId } from '../words.js'

// layout_report, render_frame and render_contact_sheet (spec 6.1, 5.3). The report needs no
// render; the two previews draw the scene at the project size in the warm page, scaled down to
// the preview width (WP 1.7), and return PNG image content beside a text summary. The page
// keeps the scene between previews until it changes. A page failure discards the warm page so
// the next call relaunches (spec 6.4).

export const layoutReportInput = {
  t: z.number().optional().describe('Seconds: one moment.'),
  scene: z.string().optional().describe('A scene id: every moment that scene can look different.'),
}

export const renderFrameInput = {
  t: z.number().describe('Seconds.'),
  overlay: z.boolean().optional().describe('Draw the guides over the frame.'),
  width: z.number().int().optional().describe('Preview width in px, default 960.'),
}

export const contactSheetInput = {
  count: z.number().int().optional().describe('Frames, default 12, at most 48.'),
  scene: z.string().optional().describe('A scene id; default the whole video.'),
  overlay: z.boolean().optional(),
  width: z.number().int().optional().describe('Tile width in px, default 320.'),
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

function checkTime(t: number, r: ResolvedScene): number {
  const last = r3(Math.max(0, r.duration - 1 / r.settings.fps))
  if (!Number.isFinite(t) || t < 0 || t >= r.duration) {
    const near = !Number.isFinite(t) || t < 0 ? 0 : last
    throw new ToolError(`t: ${t} is outside the video (0 to ${r.duration} s). Nearest: ${near}.`)
  }
  return t
}

function inRange(field: string, v: number, min: number, max: number): number {
  if (!Number.isInteger(v) || v < min || v > max) {
    const near = Math.min(max, Math.max(min, Math.round(v)))
    throw new ToolError(`${field}: ${v} is outside ${min} to ${max}. Nearest: ${near}.`)
  }
  return v
}

async function withPage<T>(
  ctx: Context,
  projectDir: string,
  what: string,
  body: (session: RenderSession) => Promise<T>,
): Promise<T> {
  try {
    const session = await ctx.host.session(projectDir)
    return await untilCrash(session, body(session))
  } catch (e) {
    if (e instanceof ToolError) throw e
    await ctx.host.discard()
    throw new ToolError(
      `${what} failed: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}. The browser will be relaunched on the next call.`,
    )
  }
}

function image(data: string, summary: unknown): CallToolResult {
  return {
    content: [
      { type: 'image', data, mimeType: 'image/png' },
      { type: 'text', text: JSON.stringify(summary, null, 2) },
    ],
  }
}

export function registerPreviewTools(server: McpServer, ctx: Context): void {
  server.registerTool(
    'layout_report',
    {
      title: 'Check the layout',
      description: description('layout_report'),
      inputSchema: layoutReportInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const r = await ctx.host.resolve(project.scene, project.dir)
        if (args.t !== undefined) {
          checkTime(args.t, r)
          return ok(lint(r, args.t))
        }
        const sceneId =
          args.scene !== undefined
            ? knownId(
                'scene',
                args.scene,
                r.scenes.map((s) => s.id),
                'scene',
              )
            : undefined
        const reports = lintScene(r, sceneId)
        const issues = uniqueIssues(reports)
        const sections = sceneId ? r.scenes.filter((s) => s.id === sceneId) : r.scenes
        return ok({
          ...(sceneId ? { scene: sceneId } : {}),
          sampled: sections.flatMap((s) => sampleTimes(s)).map(r3),
          issues,
          summary: summarize(issues),
        })
      }),
  )

  server.registerTool(
    'render_frame',
    {
      title: 'Show one frame',
      description: description('render_frame'),
      inputSchema: renderFrameInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const full = await ctx.host.resolve(project.scene, project.dir)
        const t = checkTime(args.t, full)
        const width = inRange('width', args.width ?? 960, 64, 3840)
        const report = lint(full, t)
        const highlight = [
          ...new Set(report.issues.flatMap((i) => (i.kind === 'overlap' ? [i.a, i.b] : [i.id]))),
        ]
        const shot = await withPage(ctx, project.dir, 'render_frame', (session) =>
          previewFrame(session, full, {
            t,
            width,
            overlay: args.overlay ? { highlight } : false,
          }),
        )
        return image(shot.data, {
          t,
          scene: report.sceneId,
          width: shot.width,
          height: shot.height,
          overlay: args.overlay ?? false,
          issues: report.issues,
          summary: report.summary,
          ms: shot.timing.totalMs,
        })
      }),
  )

  server.registerTool(
    'render_contact_sheet',
    {
      title: 'Show the video at a glance',
      description: description('render_contact_sheet'),
      inputSchema: contactSheetInput,
    },
    (args) =>
      guarded(async () => {
        const project = requireProject(ctx)
        const full = await ctx.host.resolve(project.scene, project.dir)
        const count = inRange('count', args.count ?? 12, 1, 48)
        const tileWidth = inRange('width', args.width ?? 320, 64, 960)
        let from = 0
        let to = full.duration
        let sceneId: string | undefined
        if (args.scene !== undefined) {
          sceneId = knownId(
            'scene',
            args.scene,
            full.scenes.map((s) => s.id),
            'scene',
          )
          const sec = full.scenes.find((s) => s.id === sceneId)!
          from = sec.start
          to = sec.end
        }
        const step = (to - from) / count
        const times = Array.from({ length: count }, (_, i) => r3(from + (i + 0.5) * step))
        const labels = times.map((t) => `${sectionAt(full, t)?.id ?? ''} · ${t.toFixed(2)} s`)
        const columns = count <= 3 ? count : count <= 16 ? 4 : 6
        const sheet = await withPage(ctx, project.dir, 'render_contact_sheet', (session) =>
          previewSheet(session, full, {
            times,
            labels,
            columns,
            tileWidth,
            overlay: args.overlay ?? false,
          }),
        )
        return image(sheet.data, {
          ...(sceneId ? { scene: sceneId } : {}),
          count,
          columns,
          tile: sheet.tile,
          frames: times.map((t, i) => ({ t, label: labels[i] })),
          ms: sheet.timing.totalMs,
        })
      }),
  )
}
