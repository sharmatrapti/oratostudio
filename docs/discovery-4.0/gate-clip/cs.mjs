// Dev-time CreateStudio driver (D8: never imported by package code). Connects to the running
// app on its debug port and evaluates a JS file in its main window, printing the JSON result.
//   node cs.mjs <file.js> [port]
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire('D:/workspaces/oratostudio/package.json')
const { chromium } = require('playwright')

const file = process.argv[2]
const port = process.argv[3] ?? '9223'
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
const pages = browser.contexts().flatMap((c) => c.pages())
const page =
  pages.find((p) => !/render-tray|devtools|render-worker|rendering/.test(p.url()) && /index|#\//.test(p.url())) ??
  pages[0]
const code = readFileSync(file, 'utf8')
try {
  const r = await page.evaluate(`(async () => { ${code} })()`)
  console.log(typeof r === 'string' ? r : JSON.stringify(r, null, 2))
} catch (e) {
  console.log('EXC', String(e).slice(0, 2000))
}
console.error('pages:', pages.map((p) => p.url()).join(' | '))
// No browser.close(): on a CDP connection it can clear contexts; exiting just drops the socket.
process.exit(0)
