import { join } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { writeProbe, type HostProbeResult } from '@oratostudio/render-host'
import type { Context } from '../context.js'
import { description } from '../descriptions.js'
import { guarded, ok, ToolError } from '../errors.js'
import { FILES } from '../project.js'

/** The spec 6.1 shape of render_probe, from the host's full probe. */
export function probeSummary(p: HostProbeResult): Record<string, unknown> {
  return {
    gpu: p.browser.webglRenderer,
    webgl: p.browser.softwareWebgl ? 'software' : 'hardware',
    hwEncode: p.page.videoEncoder.hardwareConfigSupported === true,
    rung: p.defaultRung,
    fps: Math.round(p.page.drawLoop.fps),
    chrome: p.browser.chromeVersion,
    ffmpeg: p.ffmpeg.version,
    mode: p.browser.mode,
    nvenc: p.ffmpeg.nvenc.available,
    notes: p.rungNotes,
  }
}

export function registerRenderProbe(server: McpServer, ctx: Context): void {
  server.registerTool(
    'render_probe',
    {
      title: 'Probe the render machine',
      description: description('render_probe'),
      inputSchema: {},
    },
    () =>
      guarded(async () => {
        let probe: HostProbeResult
        try {
          probe = await ctx.host.probe(ctx.project?.dir)
        } catch (e) {
          await ctx.host.discard()
          throw new ToolError(
            `probe failed: ${e instanceof Error ? e.message : String(e)}. The browser will be relaunched on the next call.`,
          )
        }
        const summary = probeSummary(probe)
        if (ctx.project) {
          summary.file = writeProbe(probe, join(ctx.project.dir, FILES.renders))
        }
        return ok(summary)
      }),
  )
}
