// Oratostudio render page. WP 0.1 ships a stub so the single-file build runs;
// WP 0.3 replaces it with the throwaway renderer (window.renderer API).

import { packageName } from './version.js'

const canvas = document.getElementById('stage') as HTMLCanvasElement | null
if (canvas) {
  canvas.width = 1920
  canvas.height = 1080
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
}

console.log(`${packageName} stub loaded`)
