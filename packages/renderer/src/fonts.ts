import { cache } from 'fabric'
import type { ResolvedScene } from '@oratostudio/scene-schema'
import { ASSETS_MOUNT } from './api.js'
import { assetUrl } from './assets.js'

// Fonts are loaded through FontFace from the asset server so Fabric measures text with the
// real glyphs: the bundled families (packages/assets/fonts) by name, and any `kind: 'font'`
// asset of the scene under its asset id as the family name.

export interface FontSource {
  file: string
  /** CSS weight descriptor; a range for variable fonts. */
  weight: string
}

export const BUNDLED_FONTS: Readonly<Record<string, FontSource>> = {
  Inter: { file: 'fonts/inter/Inter-Variable.ttf', weight: '100 900' },
}

const loaded = new Set<string>()

async function loadFace(family: string, url: string, weight: string): Promise<void> {
  const face = new FontFace(family, `url(${url})`, { weight })
  await face.load()
  document.fonts.add(face)
  loaded.add(family)
  // Fabric caches glyph widths per family; anything measured before the font arrived is wrong.
  cache.clearFontCache(family)
}

/** Load every family the scene's text elements name. Returns the families loaded so far. */
export async function loadSceneFonts(scene: ResolvedScene, baseUrl: string): Promise<string[]> {
  const families = new Set<string>()
  for (const sec of scene.scenes)
    for (const e of sec.elements) if (e.text) families.add(e.text.font)
  for (const family of families) {
    if (loaded.has(family)) continue
    const asset = scene.assets.find((a) => a.kind === 'font' && a.id === family)
    if (asset) {
      await loadFace(family, assetUrl(baseUrl, asset.src), '100 900')
      continue
    }
    const bundled = BUNDLED_FONTS[family]
    if (bundled)
      await loadFace(family, `${baseUrl}/${ASSETS_MOUNT}/${bundled.file}`, bundled.weight)
  }
  return [...loaded]
}

/** Load bundled families by name (text measurement before any scene is loaded). */
export async function loadBundledFonts(families: Iterable<string>, baseUrl: string): Promise<void> {
  for (const family of families) {
    if (loaded.has(family)) continue
    const bundled = BUNDLED_FONTS[family]
    if (bundled)
      await loadFace(family, `${baseUrl}/${ASSETS_MOUNT}/${bundled.file}`, bundled.weight)
  }
}

export function loadedFonts(): string[] {
  return [...loaded]
}
