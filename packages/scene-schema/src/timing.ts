// Timing words (spec 07, 3.2): a number of seconds, `after <id>`, `after <id> +<n>`,
// `with <id>`, `with <id> +<n>`, `match <audioId>`; durations may also be `until end`.

export type TimingRef =
  | { kind: 'absolute'; seconds: number }
  | { kind: 'after' | 'with'; id: string; offset: number }
  | { kind: 'match'; id: string }
  | { kind: 'untilEnd' }

export const TIMING_SYNTAX =
  'a number of seconds, "after <id>", "after <id> +<n>", "with <id>", "with <id> +<n>" or "match <audioId>"'
export const DURATION_SYNTAX = `${TIMING_SYNTAX}, or "until end"`

const REL = /^(after|with)\s+([A-Za-z][\w-]*)(?:\s*([+-])\s*(\d+(?:\.\d+)?))?$/
const MATCH = /^match\s+([A-Za-z][\w-]*)$/

/** Parse a timing value; `null` when the syntax is not understood. */
export function parseTiming(value: number | string, allowUntilEnd = false): TimingRef | null {
  if (typeof value === 'number') return value >= 0 ? { kind: 'absolute', seconds: value } : null
  const v = value.trim()
  if (allowUntilEnd && /^until\s+end$/i.test(v)) return { kind: 'untilEnd' }
  const m = REL.exec(v)
  if (m) {
    const offset = m[4] ? Number(m[4]) * (m[3] === '-' ? -1 : 1) : 0
    return { kind: m[1] as 'after' | 'with', id: m[2]!, offset }
  }
  const mm = MATCH.exec(v)
  if (mm) return { kind: 'match', id: mm[1]! }
  return null
}

/** The id a timing value depends on, if any. */
export function timingRefId(ref: TimingRef | null): string | null {
  if (!ref) return null
  return ref.kind === 'after' || ref.kind === 'with' || ref.kind === 'match' ? ref.id : null
}

/** Human form of a timing reference for messages: `t1 after t2`. */
export function describeTiming(id: string, ref: TimingRef): string {
  switch (ref.kind) {
    case 'absolute':
      return `${id} at ${ref.seconds}s`
    case 'untilEnd':
      return `${id} until end`
    case 'match':
      return `${id} match ${ref.id}`
    default:
      return `${id} ${ref.kind} ${ref.id}${ref.offset ? ` ${ref.offset > 0 ? '+' : ''}${ref.offset}` : ''}`
  }
}

export interface TimedItem {
  id: string
  start: number | string
  duration?: number | string | undefined
}

export interface TimingProblem {
  /** Ids involved, in order. */
  ids: string[]
  message: string
  /** Path hint: which item's field to point at. */
  itemId: string
  field: 'start' | 'duration'
}

/**
 * Checks every timing reference against the known ids and finds dependency cycles.
 * An element depends on the element it names in `start` or `duration`.
 */
export function checkTimingGraph(
  items: readonly TimedItem[],
  nearestId: (id: string) => string | null,
): TimingProblem[] {
  const problems: TimingProblem[] = []
  const known = new Set(items.map((i) => i.id))
  const edges = new Map<string, Array<{ to: string; label: string }>>()

  for (const item of items) {
    const startRef = parseTiming(item.start)
    const durRef = item.duration === undefined ? null : parseTiming(item.duration, true)
    for (const [field, ref] of [
      ['start', startRef],
      ['duration', durRef],
    ] as const) {
      const to = timingRefId(ref)
      if (!to || !ref) continue
      if (!known.has(to)) {
        const hint = nearestId(to)
        problems.push({
          ids: [item.id, to],
          itemId: item.id,
          field,
          message: `${describeTiming(item.id, ref)}: unknown id "${to}"${hint ? `; did you mean "${hint}"?` : ''}`,
        })
        continue
      }
      const list = edges.get(item.id) ?? []
      list.push({ to, label: describeTiming(item.id, ref) })
      edges.set(item.id, list)
    }
  }

  // Cycle detection by DFS with a path stack.
  const state = new Map<string, 'visiting' | 'done'>()
  const reported = new Set<string>()
  const visit = (id: string, path: Array<{ id: string; label: string }>): void => {
    state.set(id, 'visiting')
    for (const e of edges.get(id) ?? []) {
      const st = state.get(e.to)
      if (st === 'visiting') {
        const startIdx = path.findIndex((p) => p.id === e.to)
        const cycle = [...path.slice(startIdx < 0 ? 0 : startIdx), { id, label: e.label }]
        const ids = [...new Set([...cycle.map((c) => c.id), e.to])]
        const key = [...ids].sort().join('|')
        if (!reported.has(key)) {
          reported.add(key)
          const labels = cycle.map((c) => c.label).filter(Boolean)
          problems.push({
            ids,
            itemId: id,
            field: 'start',
            message: `timing cycle between ${ids.map((x) => `"${x}"`).join(' and ')}: ${labels.join(', ')}`,
          })
        }
      } else if (st !== 'done') {
        visit(e.to, [...path, { id, label: e.label }])
      }
    }
    state.set(id, 'done')
  }
  for (const item of items) if (!state.has(item.id)) visit(item.id, [])

  return problems
}
