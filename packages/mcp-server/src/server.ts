import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Context } from './context.js'
import { RenderHost } from './host.js'
import { registerElementAdd } from './tools/element_add.js'
import { registerProjectOpen } from './tools/project_open.js'
import { registerRenderProbe } from './tools/render_probe.js'
import { registerRenderVideo } from './tools/render_video.js'

export const serverName = 'oratostudio'
export const serverVersion = '0.0.0'

export interface OratostudioServer {
  server: McpServer
  ctx: Context
  close(): Promise<void>
}

/** The MCP server with the WP 1.0 tools registered. Transport is the caller's choice. */
export function createServer(opts: { host?: RenderHost } = {}): OratostudioServer {
  const ctx: Context = { project: null, host: opts.host ?? new RenderHost() }
  const server = new McpServer({ name: serverName, version: serverVersion })
  registerProjectOpen(server, ctx)
  registerElementAdd(server, ctx)
  registerRenderVideo(server, ctx)
  registerRenderProbe(server, ctx)
  return {
    server,
    ctx,
    close: async () => {
      await ctx.host.close()
      await server.close()
    },
  }
}
