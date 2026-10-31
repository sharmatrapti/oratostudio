import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Context } from './context.js'
import { RenderHost, type Host } from './host.js'
import { charactersDir } from './characters.js'
import { registerResources } from './resources.js'
import { registerCharacterAdd } from './tools/character_add.js'
import { registerElementAdd } from './tools/element_add.js'
import { registerElementTools } from './tools/elements.js'
import { registerHistory } from './tools/history.js'
import { registerMediaImport } from './tools/media_import.js'
import { registerPreviewTools } from './tools/previews.js'
import { registerProjectSettings } from './tools/project_settings.js'
import { registerSceneTools } from './tools/scenes.js'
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

/**
 * The MCP server with every M1 tool and resource (WP 1.6) and the M2 character tools
 * (WP 2.3). Transport is the caller's choice; `charactersDir` overrides the catalogue folder.
 */
export function createServer(
  opts: { host?: Host; charactersDir?: string } = {},
): OratostudioServer {
  const ctx: Context = {
    project: null,
    host: opts.host ?? new RenderHost(),
    charactersDir: opts.charactersDir ?? charactersDir(),
  }
  const server = new McpServer({ name: serverName, version: serverVersion })
  registerProjectOpen(server, ctx)
  registerProjectSettings(server, ctx)
  registerSceneTools(server, ctx)
  registerElementAdd(server, ctx)
  registerCharacterAdd(server, ctx)
  registerElementTools(server, ctx)
  registerMediaImport(server, ctx)
  registerPreviewTools(server, ctx)
  registerRenderVideo(server, ctx)
  registerRenderProbe(server, ctx)
  registerHistory(server, ctx)
  registerResources(server, ctx)
  return {
    server,
    ctx,
    close: async () => {
      await ctx.host.close()
      await server.close()
    },
  }
}
