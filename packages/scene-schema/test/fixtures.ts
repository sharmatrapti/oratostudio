import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const fixturesDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'fixtures',
  'scenes',
)

export function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixturesDir, name), 'utf8'))
}

export function invalidFixtureNames(): string[] {
  return readdirSync(fixturesDir)
    .filter((f) => f.startsWith('invalid-') && f.endsWith('.json'))
    .sort()
}
