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
const ed = findComp('addSpritePreset').proxy
const pm = ed.projectManager
const el = pm.project.tracks.flatMap((t) => t.elements ?? []).find((e) => e.assetId === 'm564a-j8wg')
el.spriteTimeline.find((a) => a.name === 'Talking').duration = 8
el.timeline.duration = el.spriteTimeline.reduce((s, a) => s + a.duration, 0)
pm.loadSpriteFrames(el.assetId, el.videoPathLow, el.spriteTimeline)
pm.setCurrentTime(ed.ui.currentContainer, 0)
ed.canvasManager.render()
ed.stateManager.save(0)
const comps = allComps()
const pub = comps.find((c) => typeof c.type?.methods?.setPublishFormat === 'function' || typeof c.setupState?.setPublishFormat === 'function')
const m = pub ? Object.keys(pub.type?.methods ?? {}) : []
const f = (k) => String(pub?.type?.methods?.[k] ?? '').slice(0, 1400)
const data = pub ? Object.fromEntries(Object.entries(pub.data ?? {}).filter(([, v]) => typeof v !== 'object' || v === null).slice(0, 40)) : null
return { duration: el.timeline.duration, pub: !!pub, methods: m, data, addQueue: f('addQueue'), setPublishFormat: f('setPublishFormat') }
