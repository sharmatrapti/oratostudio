import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Scene } from '@oratostudio/scene-schema'
import { FILES } from './project.js'

// History (spec 07, section 4): a full scene snapshot after each mutating tool as
// history/NNNN.json, and one line per snapshot in history/log.jsonl. Undo and redo move a
// cursor over these in WP 1.6.

export interface HistoryEntry {
  n: number
  tool: string
  args: unknown
  summary: string
  at: string
}

const LOG = 'log.jsonl'

export function listHistory(dir: string): HistoryEntry[] {
  const file = join(dir, FILES.history, LOG)
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as HistoryEntry)
}

export function historyCount(dir: string): number {
  return listHistory(dir).length
}

/** Write the next numbered snapshot and its log line; returns its number. */
export function snapshot(
  dir: string,
  scene: Scene,
  entry: { tool: string; args: unknown; summary: string },
): number {
  const histDir = join(dir, FILES.history)
  mkdirSync(histDir, { recursive: true })
  const last = listHistory(dir).at(-1)
  const n = (last?.n ?? 0) + 1
  const record: HistoryEntry = { n, ...entry, at: new Date().toISOString() }
  writeFileSync(
    join(histDir, `${String(n).padStart(4, '0')}.json`),
    JSON.stringify(scene, null, 2) + '\n',
  )
  appendFileSync(join(histDir, LOG), JSON.stringify(record) + '\n')
  return n
}

export function snapshotPath(dir: string, n: number): string {
  return join(dir, FILES.history, `${String(n).padStart(4, '0')}.json`)
}
