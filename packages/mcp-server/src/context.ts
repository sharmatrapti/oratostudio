import type { RenderHost } from './host.js'
import type { OpenProject } from './project.js'
import { ToolError } from './errors.js'

/** What every tool sees: the one open project and the warm render host. */
export interface Context {
  project: OpenProject | null
  host: RenderHost
}

export function requireProject(ctx: Context): OpenProject {
  if (!ctx.project) throw new ToolError('no project is open. Call project_open first.')
  return ctx.project
}
