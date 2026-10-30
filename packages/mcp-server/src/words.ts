import { nearest } from '@oratostudio/scene-schema'
import { ToolError } from './errors.js'

// Word validation for tool arguments (spec 6.4). Tools take words as plain strings in their
// SDK schemas and check them here, so a wrong word comes back as
// `<field>: "<value>" is not a <what>. Did you mean "<nearest>"? <What>s: a, b, c.`
// instead of the SDK's generic enum message.

export function wordError(
  field: string,
  value: unknown,
  options: readonly string[],
  what: string,
): ToolError {
  const v = String(value)
  // Vocabulary synonyms count here (bottom -> lower-third); ids below do not use them.
  const hint = nearest(v, options)
  const list = options.length <= 40 ? ` ${capital(what)}s: ${options.join(', ')}.` : ''
  return new ToolError(
    `${field}: "${v}" is not ${article(what)} ${what}.${hint ? ` Did you mean "${hint.value}"?` : ''}${list}`,
  )
}

export function word<T extends string>(
  field: string,
  value: unknown,
  options: readonly T[],
  what: string,
): T {
  if (typeof value === 'string' && (options as readonly string[]).includes(value)) return value as T
  throw wordError(field, value, options, what)
}

/** An id that must exist: the message names the nearest existing id. */
export function knownId(
  field: string,
  value: unknown,
  ids: readonly string[],
  what: string,
): string {
  if (typeof value === 'string' && ids.includes(value)) return value
  const v = String(value)
  const hint = nearest(v, ids, {})
  throw new ToolError(
    `${field}: "${v}" is not ${article(what)} ${what} of this project.${hint ? ` Did you mean "${hint.value}"?` : ''}${ids.length && ids.length <= 40 ? ` ${capital(what)}s: ${ids.join(', ')}.` : ''}`,
  )
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function article(s: string): string {
  return /^[aeiou]/i.test(s) ? 'an' : 'a'
}
