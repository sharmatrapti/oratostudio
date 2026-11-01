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
el.resolution = 'high'
el.videoPath = el.videoPathHigh
ed.stateManager.save(0)
const pub = allComps().find((c) => typeof c.type?.methods?.setPublishFormat === 'function').proxy
pub.setPublishFormat('video', 'webm')
pub.transparentVideo = true
pub.studioSync = false
pub.outputFile = 'D:/workspaces/oratostudio/art/createstudio/jack-gate.webm'
const fmt = pub.currentPublishFormat
pub.addQueue()
await sleep(500)
const q = window.cs.fs.readdirSync(ed.globals?.paths?.queue ?? 'C:/Users/incre/AppData/Roaming/CreateStudio4/queue/')
const r = await window.cs.renderQueue.submit()
return { fmt, size: [pub.videoWidth, pub.videoHeight], queue: q, submit: r ?? null }
