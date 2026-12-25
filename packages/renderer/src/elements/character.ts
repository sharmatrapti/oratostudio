import { FabricImage } from 'fabric'
import { spriteFrameAt, type ResolvedElement, type ResolvedScene } from '@oratostudio/scene-schema'
import { assetUrl, findAsset } from '../assets.js'
import { PICTURE_DEFAULTS, type SceneElement } from './base.js'
import { openPictures } from './frames.js'

// 2D character (spec 07, sections 7 and 9.1). One long alpha video holds every action; the
// resolver turned the element's action list into a sprite timeline (WP 2.1), and each seek maps
// the element time to a source frame through it, decoded forward (frames.ts, WP 2.11). The frame is drawn through an offscreen canvas
// at the drawn size: the action's crop of the beauty frame, then, when the asset has a tint mask
// and the element a tint colour, that colour multiplied in through the mask frame at the same
// time. Fabric draws the canvas, flipped for a mirrored character. Bottom anchoring on groundY
// is in the resolved box already.

/** `media/nikki/high.webm` with mask suffix `mask` is `media/nikki/high.mask.webm`. */
export function maskSrc(src: string, suffix: string): string {
  const dot = src.lastIndexOf('.')
  const slash = Math.max(src.lastIndexOf('/'), src.lastIndexOf('\\'))
  return dot > slash ? `${src.slice(0, dot)}.${suffix}${src.slice(dot)}` : `${src}.${suffix}`
}

export async function createCharacter(
  el: ResolvedElement,
  scene: ResolvedScene,
  baseUrl: string,
): Promise<SceneElement> {
  if (el.type !== 'character2d' || el.source.type !== 'character2d' || !el.asset || !el.sprite) {
    throw new Error(`element "${el.id}" is not a resolved character element`)
  }
  const sprite = el.sprite
  const asset = findAsset(scene, el.asset)
  const tint = el.tint && asset.meta.tint ? el.tint : null
  // The resolver chose the smallest file at least the drawn size (WP 2.5); its mask sits beside it.
  const src = el.characterFile?.src ?? asset.src
  const [beauty, mask] = await Promise.all([
    openPictures(assetUrl(baseUrl, src)),
    tint ? openPictures(assetUrl(baseUrl, maskSrc(src, asset.meta.tint!.mask))) : null,
  ])
  const natW = beauty.width
  const natH = beauty.height
  const actions = asset.meta.actions ?? {}
  // Crops are in info.json's source pixels; the file may be a smaller size of the same frame.
  const infoW = asset.meta.width ?? natW
  const infoH = asset.meta.height ?? natH

  // The stage is the drawn size; the resolver sized the box by `contain` from the info.json
  // size, and the real video size maps onto it.
  const stage = document.createElement('canvas')
  stage.width = Math.max(1, Math.round(el.box.w))
  stage.height = Math.max(1, Math.round(el.box.h))
  const ctx = stage.getContext('2d')!
  const kx = natW / infoW
  const ky = natH / infoH
  const sx = stage.width / infoW
  const sy = stage.height / infoH
  let layer: HTMLCanvasElement | null = null
  if (mask) {
    layer = document.createElement('canvas')
    layer.width = stage.width
    layer.height = stage.height
  }

  const img = new FabricImage(stage, {
    ...PICTURE_DEFAULTS,
    width: stage.width,
    height: stage.height,
    left: el.box.x,
    top: el.box.y,
    flipX: el.mirror === true,
  })
  img.setCoords()

  const drawCrop = (c: CanvasRenderingContext2D, v: CanvasImageSource, action: string) => {
    const crop = actions[action]?.crop ?? { x: 0, y: 0, width: infoW, height: infoH }
    c.drawImage(
      v,
      crop.x * kx,
      crop.y * ky,
      crop.width * kx,
      crop.height * ky,
      crop.x * sx,
      crop.y * sy,
      crop.width * sx,
      crop.height * sy,
    )
  }

  const facing = asset.meta.facing
  let drawnFrame = -1
  return {
    id: el.id,
    sceneId: el.sceneId,
    start: el.start,
    end: el.end,
    object: img,
    // Only a character that walks moves; the others keep the object where it is.
    ...(sprite.walk
      ? { shiftAt: (t: number) => (spriteFrameAt(sprite, t - el.start)?.walk?.shift ?? 0) * sx }
      : {}),
    async updateAtTime(t: number) {
      const f = spriteFrameAt(sprite, t - el.start)
      if (!f) return
      // She faces the way she walks; standing, the side her slot gives her.
      img.set('flipX', f.walk ? (f.walk.dir === 1) === (facing === 'left') : el.mirror === true)
      if (f.frame === drawnFrame) return
      const [picture, zone] = await Promise.all([
        beauty.at(f.videoTime),
        mask ? mask.at(f.videoTime) : null,
      ])
      drawnFrame = f.frame
      ctx.globalCompositeOperation = 'source-over'
      ctx.clearRect(0, 0, stage.width, stage.height)
      drawCrop(ctx, picture, f.action)
      if (zone && layer && tint) {
        // Colour where the beauty frame is opaque and the mask is white, multiplied in.
        const lc = layer.getContext('2d')!
        lc.globalCompositeOperation = 'source-over'
        lc.clearRect(0, 0, layer.width, layer.height)
        lc.drawImage(stage, 0, 0)
        lc.globalCompositeOperation = 'source-in'
        lc.fillStyle = tint
        lc.fillRect(0, 0, layer.width, layer.height)
        lc.globalCompositeOperation = 'destination-in'
        drawCrop(lc, zone, f.action)
        ctx.globalCompositeOperation = 'multiply'
        ctx.drawImage(layer, 0, 0)
        ctx.globalCompositeOperation = 'source-over'
      }
    },
    frames: () => beauty.kind,
    dispose() {
      beauty.dispose()
      mask?.dispose()
    },
  }
}
