import { cache } from 'fabric'
import { ASSETS_MOUNT } from './api.js'

// Bundled fonts (packages/assets/fonts). Loaded through FontFace from the asset server so
// Fabric measures text with the real glyphs. Web fonts named by the scene arrive in WP 1.1.

export interface FontSource {
  file: string
  /** CSS weight descriptor; a range for variable fonts. */
  weight: string
}

export const BUNDLED_FONTS: Readonly<Record<string, FontSource>> = {
  Inter: { file: 'fonts/inter/Inter-Variable.ttf', weight: '100 900' },
}

const loaded = new Set<string>()

/** Load every family in `families` that is bundled and not loaded yet. Returns the loaded set. */
export async function loadFonts(families: Iterable<string>, baseUrl: string): Promise<string[]> {
  for (const family of families) {
    if (loaded.has(family)) continue
    const src = BUNDLED_FONTS[family]
    if (!src) continue
    const url = `${baseUrl}/${ASSETS_MOUNT}/${src.file}`
    const face = new FontFace(family, `url(${url})`, { weight: src.weight })
    await face.load()
    document.fonts.add(face)
    loaded.add(family)
    // Fabric caches glyph widths per family; anything measured before the font arrived is wrong.
    cache.clearFontCache(family)
  }
  return [...loaded]
}

export function loadedFonts(): string[] {
  return [...loaded]
}
