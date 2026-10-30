#!/usr/bin/env node
// Regenerates packages/scene-schema/src/layout/inter-metrics.json: advance widths of the bundled
// Inter at weights 100..900 and kerning pairs at the role weights (400, 500, 600, 700), in
// 1/1000 em, measured by the render page's canvas in Chrome (spec 07, section 5.1). The table
// mock in layout/fit.ts applies Fabric 7's wrap to these numbers so unit tests lay text out
// the way the page does. Needs Chrome; build first: pnpm build.
//
//   node scripts/gen-inter-metrics.mjs
/* global window, document */ // used inside page.evaluate, which runs in the page
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { openSession } = await import(
  pathToFileURL(join(root, 'packages', 'render-host', 'dist', 'index.js')).href
)
const out = join(root, 'packages', 'scene-schema', 'src', 'layout', 'inter-metrics.json')

const session = await openSession({ projectDir: join(root, 'fixtures') })
try {
  // Loads the bundled Inter into the page.
  await session.page.evaluate(
    (base) =>
      window.renderer.measureText(
        [{ text: 'x', font: 'Inter', fontSize: 10, weight: 400, maxWidth: 100, lineHeight: 1.2 }],
        base,
      ),
    session.assets.baseUrl,
  )
  const data = await session.page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d')
    const chars = []
    for (let c = 32; c < 127; c++) chars.push(String.fromCharCode(c))
    for (const c of 'äöüßéèàçñ’“”–—…') chars.push(c)
    const r1 = (n) => Math.round(n * 10) / 10
    const weights = {}
    const kerning = {}
    for (let w = 100; w <= 900; w += 100) {
      ctx.font = `${w} 1000px Inter`
      const adv = Object.fromEntries(chars.map((ch) => [ch, ctx.measureText(ch).width]))
      weights[w] = Object.fromEntries(chars.map((ch) => [ch, r1(adv[ch])]))
      if (![400, 500, 600, 700].includes(w)) continue
      const pairs = {}
      for (const a of chars)
        for (const b of chars) {
          const k = ctx.measureText(a + b).width - adv[a] - adv[b]
          if (Math.abs(k) >= 0.5) pairs[a + b] = r1(k)
        }
      kerning[w] = pairs
    }
    return { weights, kerning }
  })
  writeFileSync(
    out,
    JSON.stringify({
      font: 'Inter',
      unitsPerEm: 1000,
      source: 'scripts/gen-inter-metrics.mjs (Chrome canvas in the render page)',
      ...data,
    }) + '\n',
  )
  const pairs = Object.values(data.kerning).reduce((n, p) => n + Object.keys(p).length, 0)
  console.log(`wrote ${out}: ${pairs} kerning pairs`)
} finally {
  await session.close()
}
