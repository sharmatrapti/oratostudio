function allComps() {
  const root = document.querySelector('#app')._vnode?.component
  const seen = new Set(); const out = []; const stack = [root]
  const walk = (v) => {
    if (!v || typeof v !== 'object') return
    if (v.component) stack.push(v.component)
    if (Array.isArray(v.children)) v.children.forEach(walk)
    if (Array.isArray(v.dynamicChildren)) v.dynamicChildren.forEach(walk)
    if (v.suspense) walk(v.suspense.activeBranch)
  }
  while (stack.length) {
    const c = stack.pop(); if (!c || seen.has(c)) continue; seen.add(c); out.push(c)
    walk(c.subTree)
  }
  return out
}
function has(c, m) {
  try { if (c.proxy && typeof c.proxy[m] === 'function') return true } catch {}
  try { if (c.setupState && typeof c.setupState[m] === 'function') return true } catch {}
  try { if (c.exposed && typeof c.exposed[m] === 'function') return true } catch {}
  return false
}
function findComp(m) { return allComps().find((c) => has(c, m)) ?? null }
function clickText(t) { const el = [...document.querySelectorAll('button, a, div, span')].reverse().find(e => e.textContent.trim() === t && e.offsetParent); if (el) el.click(); return !!el }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const comps = allComps()
const sizer = comps.find((c) => typeof c.type?.methods?.applyCanvasSize === 'function')
await sizer.proxy.applyCanvasSize(1080, 1080)
await sleep(800)
const ed = findComp('addSpritePreset').proxy
const el = await ed.addSpritePreset('m564a-j8wg')
await sleep(1500)
const info = JSON.parse(window.cs.fs.readFileSync(ed.resourcesManager.getResourceFolder('m564a-j8wg') + '/info.json', 'utf8'))
const proj = ed.projectManager.project
const found = proj.tracks.flatMap((t) => t.elements ?? []).find((e) => e.assetId === 'm564a-j8wg')
const pick = (o) => Object.fromEntries(Object.entries(o).filter(([k, v]) => typeof v !== 'object' || ['timeline', 'spriteTimeline', 'position', 'size', 'scale'].includes(k)))
return {
  settings: { w: proj.settings.width, h: proj.settings.height, bg: proj.settings.background },
  element: found ? pick(found) : el,
  actions: Object.fromEntries(Object.entries(info.actions).map(([k, a]) => [k, [a.start, a.end, a.loop?.start, a.loop?.end, a.default ? 'default' : '']])),
  infoSize: [info.width, info.height, info.fps],
}
