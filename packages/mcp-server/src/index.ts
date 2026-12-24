// @oratostudio/mcp-server
// MCP server over stdio (spec 07, section 6). `oratostudio` on the command line starts it;
// `createServer()` builds the same server for tests on the SDK's in-memory transport.
import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createServer } from './server.js'

export const packageName = '@oratostudio/mcp-server'
export { createServer, serverName, serverVersion } from './server.js'
export type { OratostudioServer } from './server.js'
export { MockHost, RenderHost } from './host.js'
export type { Host } from './host.js'
export { description, examples, toolsDir } from './descriptions.js'
export type { Example } from './descriptions.js'
export { probeFile } from './tools/media_import.js'
export { styleGuide } from './resources.js'
export type { Context } from './context.js'
export * from './project.js'
export * from './history.js'
export { addElement, nextId } from './tools/element_add.js'
export { addCharacter } from './tools/character_add.js'
export {
  bestVideo,
  catalogueAsset,
  catalogueSummary,
  characterMeta,
  charactersDir,
  folderSizes,
  variantsFor,
  listCharacters,
  readCharacterFolder,
} from './characters.js'
export type { CatalogueEntry, CharacterFolder } from './characters.js'
export { edgeProblem, edgeProvider, edgeRate } from './voice/edge.js'
export { wavDuration } from './voice/wav.js'
export type { Voice, VoiceProvider, VoiceRequest } from './voice/provider.js'
export { probeSummary } from './tools/render_probe.js'

export async function main(): Promise<void> {
  const { server, close } = createServer()
  const transport = new StdioServerTransport()
  const shutdown = async () => {
    await close().catch(() => {})
    process.exit(0)
  }
  process.stdin.on('close', () => void shutdown())
  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())
  await server.connect(transport)
}

function isMain(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href
  } catch {
    return false
  }
}

if (isMain()) {
  main().catch((e) => {
    process.stderr.write(`${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`)
    process.exit(1)
  })
}
