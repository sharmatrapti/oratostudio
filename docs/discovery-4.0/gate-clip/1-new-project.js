const el = [...document.querySelectorAll('button, a, div, span')].find(e => e.textContent.trim() === 'Start from Scratch' && e.offsetParent)
if (!el) return 'not found'
el.click()
await new Promise(r => setTimeout(r, 2500))
const gp = document.querySelector('#app').__vue_app__.config.globalProperties
return { route: gp.$route.fullPath, text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 700) }
