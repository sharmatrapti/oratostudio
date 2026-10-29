import { FabricImage, Rect, Shadow } from 'fabric'
import type { ResolvedElement, ResolvedScene } from '@oratostudio/scene-schema'
import { assetUrl, findAsset } from '../assets.js'
import { fitPicture, PICTURE_DEFAULTS, type SceneElement } from './base.js'

/** An image asset drawn into its resolved box with `cover` or `contain` (spec 5.1). */
export async function createImage(
  el: ResolvedElement,
  scene: ResolvedScene,
  baseUrl: string,
): Promise<SceneElement> {
  if (el.type !== 'image' || el.source.type !== 'image' || !el.asset) {
    throw new Error(`element "${el.id}" is not a resolved image element`)
  }
  const asset = findAsset(scene, el.asset)
  const img = await FabricImage.fromURL(assetUrl(baseUrl, asset.src), {}, { ...PICTURE_DEFAULTS })
  const natW = img.width
  const natH = img.height
  fitPicture(img, natW, natH, el.box, el.fit ?? 'contain')
  if (el.source.radius) {
    // Clip in the object's own (unscaled, centred) coordinates.
    const r = el.source.radius / (img.scaleX || 1)
    img.clipPath = new Rect({
      originX: 'center',
      originY: 'center',
      left: 0,
      top: 0,
      width: img.width,
      height: img.height,
      rx: r,
      ry: r,
    })
  }
  if (el.source.shadow) {
    img.shadow = new Shadow({ color: 'rgba(0,0,0,0.45)', blur: 24, offsetX: 0, offsetY: 8 })
  }
  return { id: el.id, sceneId: el.sceneId, start: el.start, end: el.end, object: img }
}
