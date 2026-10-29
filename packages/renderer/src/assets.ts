import type { ResolvedScene } from '@oratostudio/scene-schema'
import { ASSETS_MOUNT, PROJECT_MOUNT } from './api.js'

/**
 * URL of an asset `src` on the host's asset server: `assets://fonts/x.ttf` comes from the
 * `assets` mount (packages/assets), anything else is relative to the project folder.
 */
export function assetUrl(baseUrl: string, src: string): string {
  if (src.startsWith('assets://'))
    return `${baseUrl}/${ASSETS_MOUNT}/${src.slice('assets://'.length)}`
  return `${baseUrl}/${PROJECT_MOUNT}/${src.replace(/^\.?\//, '')}`
}

export function findAsset(scene: ResolvedScene, id: string): ResolvedScene['assets'][number] {
  const a = scene.assets.find((x) => x.id === id)
  if (!a) throw new Error(`asset "${id}" is not in the scene`)
  return a
}
