import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { OpError, ResolveError, SceneValidationError } from '@oratostudio/scene-schema'

// Spec 6.4: every tool error is `isError: true` with text of the form
// `<field>: <problem>. <nearest valid values or fix>.` and never a stack trace.

export class ToolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ToolError'
  }
}

export function ok(data: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
}

export function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] }
}

/** The one-line, stack-free text for an error thrown inside a tool. */
export function describeError(e: unknown): string {
  if (e instanceof SceneValidationError) return e.errors.join('\n')
  if (e instanceof ResolveError) return e.message
  if (e instanceof OpError) return e.message
  if (e instanceof ToolError) return e.message
  if (e instanceof Error) return e.message
  return String(e)
}

/** Run a tool body; any throw becomes a corrective error result. */
export async function guarded(body: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await body()
  } catch (e) {
    return fail(describeError(e))
  }
}
