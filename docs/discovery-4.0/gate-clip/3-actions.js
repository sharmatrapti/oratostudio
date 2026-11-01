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
const proj = pm.project
const el = proj.tracks.flatMap((t) => t.elements ?? []).find((e) => e.assetId === 'm564a-j8wg')
const plan = [['Idle', 4], ['Wave', 3], ['Talking', 4], ['Pointing', 4]]
el.spriteTimeline = plan.map(([name, duration]) => ({ id: crypto.randomUUID(), name, duration, loopable: true }))
el.timeline.duration = plan.reduce((s, [, d]) => s + d, 0)
el.scaleX = 0.5
el.scaleY = 0.5
pm.loadSpriteFrames(el.assetId, el.videoPathLow, el.spriteTimeline)
pm.setCurrentTime(ed.ui.currentContainer, 0)
ed.canvasManager.render()
ed.stateManager.save(0)
await sleep(1500)
return { sprite: el.spriteTimeline.map((a) => [a.name, a.duration]), duration: el.timeline.duration }
