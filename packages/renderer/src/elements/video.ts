import { FabricImage } from 'fabric'
import type { ResolvedElement, ResolvedScene } from '@oratostudio/scene-schema'
import { assetUrl, findAsset } from '../assets.js'
import { fitPicture, PICTURE_DEFAULTS, type SceneElement } from './base.js'

// Video through a <video> element drawn by Fabric (spec 07, section 7). The element never
// plays; every frame is `currentTime = target` awaited on `seeked`, so the picture at time t is
// deterministic. Alpha WebM composites through the browser. Audio of the clip is mixed by
// ffmpeg in WP 1.5, never played here.

/** How long to wait for one seek before giving up on the frame. */
const SEEK_TIMEOUT_MS = 10_000

export function loadVideoElement(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'auto'
    v.playsInline = true
    v.crossOrigin = 'anonymous'
    v.addEventListener(
      'loadeddata',
      () => {
        v.width = v.videoWidth
        v.height = v.videoHeight
        resolve(v)
      },
      { once: true },
    )
    v.addEventListener('error', () => reject(new Error(`video failed to load: ${url}`)), {
      once: true,
    })
    v.src = url
    v.load()
  })
}

/** Set currentTime and resolve once the frame for it is decoded. */
export function seekVideo(v: HTMLVideoElement, target: number): Promise<void> {
  if (Math.abs(v.currentTime - target) < 1e-4 && v.readyState >= 2) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      v.removeEventListener('seeked', done)
      reject(new Error(`video seek to ${target.toFixed(3)} s timed out`))
    }, SEEK_TIMEOUT_MS)
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    v.addEventListener('seeked', done, { once: true })
    v.currentTime = target
  })
}

export async function createVideo(
  el: ResolvedElement,
  scene: ResolvedScene,
  baseUrl: string,
): Promise<SceneElement> {
  if (el.type !== 'video' || el.source.type !== 'video' || !el.asset) {
    throw new Error(`element "${el.id}" is not a resolved video element`)
  }
  const src = el.source
  const asset = findAsset(scene, el.asset)
  const video = await loadVideoElement(assetUrl(baseUrl, asset.src))
  const natW = video.videoWidth
  const natH = video.videoHeight
  const img = new FabricImage(video, { ...PICTURE_DEFAULTS, width: natW, height: natH })
  fitPicture(img, natW, natH, el.box, el.fit ?? 'contain')

  const fps = scene.settings.fps
  const clipDuration = Number.isFinite(video.duration) ? video.duration : (asset.meta.duration ?? 0)
  const trimStart = src.trim?.start ?? 0
  const trimEnd = Math.min(src.trim?.end ?? clipDuration, clipDuration)
  const clipLen = Math.max(0, trimEnd - trimStart)
  // Land in the middle of a frame interval so rounding never shows the neighbouring frame.
  const half = 0.5 / fps
  const lastStart = Math.max(0, clipLen - 1 / fps)

  return {
    id: el.id,
    sceneId: el.sceneId,
    start: el.start,
    end: el.end,
    object: img,
    async updateAtTime(t: number) {
      let local = Math.max(0, t - el.start)
      if (src.loop && clipLen > 0) local = local % clipLen
      // Snap to the frame grid of the project, then to mid-frame.
      local = Math.min(Math.round(local * fps) / fps, lastStart) + half
      await seekVideo(video, trimStart + local)
    },
  }
}
