import type { Host } from './host.js'
import type { OpenProject } from './project.js'
import type { VoiceProvider } from './voice/provider.js'
import { ToolError } from './errors.js'

/** What every tool sees: the one open project and the warm render host. */
export interface Context {
  project: OpenProject | null
  host: Host
  /** The character catalogue folder (`packages/assets/characters`; tests point it elsewhere). */
  charactersDir: string
  /** Voice providers (spec 9.3), the default first. */
  voices: VoiceProvider[]
}

export function requireProject(ctx: Context): OpenProject {
  if (!ctx.project) throw new ToolError('no project is open. Call project_open first.')
  return ctx.project
}
