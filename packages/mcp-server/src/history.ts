import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { validateScene, type Scene } from '@oratostudio/scene-schema'
import { FILES, writeAtomic } from './project.js'

// History (spec 07, section 4): a full scene snapshot after each mutating tool as
// history/NNNN.json, one line per snapshot in history/log.jsonl, and a cursor
// (history/cursor.json) naming the snapshot scene.json currently equals. Undo and redo move
// the cursor and restore that snapshot byte for byte; a new edit after an undo drops the
// snapshots after the cursor (linear history, like any editor).

export interface HistoryEntry {
  n: number
  tool: string
  args: unknown
  summary: string
  at: string
}

const LOG = 'log.jsonl'
const CURSOR = 'cursor.json'

function histDir(dir: string): string {
  return join(dir, FILES.history)
}

export function snapshotPath(dir: string, n: number): string {
  return join(histDir(dir), `${String(n).padStart(4, '0')}.json`)
}

export function listHistory(dir: string): HistoryEntry[] {
  const file = join(histDir(dir), LOG)
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as HistoryEntry)
}

export function historyCount(dir: string): number {
  return listHistory(dir).length
}

/** The snapshot scene.json equals: the cursor file, else the last snapshot. */
export function cursor(dir: string): number {
  const file = join(histDir(dir), CURSOR)
  if (existsSync(file)) return (JSON.parse(readFileSync(file, 'utf8')) as { n: number }).n
  return listHistory(dir).at(-1)?.n ?? 0
}

function setCursor(dir: string, n: number): void {
  writeAtomic(join(histDir(dir), CURSOR), JSON.stringify({ n }) + '\n')
}

export function sceneText(scene: Scene): string {
  return JSON.stringify(scene, null, 2) + '\n'
}

/**
 * Write the next numbered snapshot and its log line, after dropping any redo branch;
 * returns its number.
 */
export function snapshot(
  dir: string,
  scene: Scene,
  entry: { tool: string; args: unknown; summary: string },
): number {
  mkdirSync(histDir(dir), { recursive: true })
  const at = cursor(dir)
  const kept = listHistory(dir).filter((e) => e.n <= at)
  for (const e of listHistory(dir)) if (e.n > at) rmSync(snapshotPath(dir, e.n), { force: true })
  const n = (kept.at(-1)?.n ?? 0) + 1
  const record: HistoryEntry = { n, ...entry, at: new Date().toISOString() }
  writeFileSync(snapshotPath(dir, n), sceneText(scene))
  writeAtomic(
    join(histDir(dir), LOG),
    [...kept, record].map((e) => JSON.stringify(e)).join('\n') + '\n',
  )
  setCursor(dir, n)
  return n
}

/**
 * Make sure the scene as opened is snapshot 1, so the first edit can be undone. Returns true
 * when it wrote that snapshot (the caller then normalises scene.json to the same bytes).
 */
export function ensureBaseline(dir: string, scene: Scene): boolean {
  if (historyCount(dir) > 0) return false
  snapshot(dir, scene, { tool: 'project_open', args: {}, summary: 'opened the project' })
  return true
}

/**
 * Move the cursor by `delta` snapshots (negative = undo) and return the scene there. Throws a
 * plain Error with the reason when there is nothing to undo or redo.
 */
export function moveCursor(
  dir: string,
  delta: number,
): { n: number; scene: Scene; text: string; entry: HistoryEntry } {
  const entries = listHistory(dir)
  const at = cursor(dir)
  const i = entries.findIndex((e) => e.n === at)
  const target = entries[i + delta]
  if (!target || i < 0) {
    const what = delta < 0 ? 'undo' : 'redo'
    const room = delta < 0 ? i : entries.length - 1 - i
    throw new Error(
      `steps: nothing to ${what}${room > 0 ? ` beyond ${room} step${room === 1 ? '' : 's'}` : ''}. History has ${entries.length} snapshot${entries.length === 1 ? '' : 's'}, at ${at}.`,
    )
  }
  const text = readFileSync(snapshotPath(dir, target.n), 'utf8')
  const scene = validateScene(JSON.parse(text))
  setCursor(dir, target.n)
  return { n: target.n, scene, text, entry: target }
}
