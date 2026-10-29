import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const fontsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fonts')

describe('bundled fonts', () => {
  it('every font family ships a LICENSE and at least one font file', () => {
    const families = readdirSync(fontsDir, { withFileTypes: true }).filter((d) => d.isDirectory())
    expect(families.length).toBeGreaterThan(0)
    for (const fam of families) {
      const dir = join(fontsDir, fam.name)
      expect(existsSync(join(dir, 'LICENSE')), `${fam.name}/LICENSE`).toBe(true)
      const fonts = readdirSync(dir).filter((f) => /\.(ttf|otf|woff2?)$/i.test(f))
      expect(fonts.length, `${fam.name} has no font file`).toBeGreaterThan(0)
    }
  })

  it('Inter is present under the SIL Open Font License', () => {
    const license = readFileSync(join(fontsDir, 'inter', 'LICENSE'), 'utf8')
    expect(license).toMatch(/SIL Open Font License/i)
  })
})
