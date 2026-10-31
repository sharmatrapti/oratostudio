// Prepare the Milestone 1 manual acceptance project (docs/acceptance/m1/README.md): the M1
// acceptance start scene with its media in fixtures/out/acceptance-m1, replacing any earlier copy.
import { copyFileSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const fixtures = join(root, 'fixtures')
const dir = join(fixtures, 'out', 'acceptance-m1')

rmSync(dir, { recursive: true, force: true })
for (const sub of ['media', 'renders', 'history']) mkdirSync(join(dir, sub), { recursive: true })
copyFileSync(join(fixtures, 'scenes', 'm1-acceptance-start.json'), join(dir, 'scene.json'))
for (const f of ['logo.png', 'voice.wav']) {
  copyFileSync(join(fixtures, 'media', f), join(dir, 'media', f))
}
console.log(`acceptance project ready: ${dir}`)
