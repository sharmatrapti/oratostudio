import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { assetsDir } from '@oratostudio/render-host'
import {
  parseCharacterInfo,
  parseScene,
  type AssetT,
  type CharacterInfoT,
  type Scene,
} from '@oratostudio/scene-schema'

// The character catalogue (spec 07, 6.2 `assets://characters` and 9.1): one folder per
// character under packages/assets/characters/<name>/ with info.json, the alpha video at one or
// more sizes and, for a recolourable character, the tint mask next to it. The same reader
// serves media_import for a character folder dropped into a project (a CreateStudio export,
// D8). Nothing here touches ffprobe; the catalogue trusts info.json.

/** `packages/assets/characters`, the shipped catalogue. */
export function charactersDir(): string {
  return join(assetsDir(), 'characters')
}

export interface CharacterFolder {
  name: string
  folder: string
  info: CharacterInfoT
  /** Files in the folder. */
  files: string[]
  /** The video to play: high.webm, then mid, then low, else the first WebM that is not a mask. */
  video: string
  /** The tint mask next to `video`, when info.json declares a tint. */
  mask: string | null
  /**
   * The sizes present (`high`, `mid`, `low`, each with its mask when there is a tint), at the
   * packer's sizes: full, half and a quarter of info.json's size (WP 2.5). Empty for a folder
   * whose video is not named by size, such as a vendor export.
   */
  sizes: { file: string; width: number; height: number }[]
}

export type CatalogueEntry = CharacterFolder | { name: string; folder: string; errors: string[] }

export function isUsable(e: CatalogueEntry): e is CharacterFolder {
  return 'info' in e
}

const SIZE_ORDER = ['high.webm', 'mid.webm', 'low.webm']

/** The playable WebM of a character folder, masks excluded. */
export function bestVideo(files: string[], maskSuffix?: string): string | null {
  const isMask = (f: string) =>
    /\.mask\.webm$/i.test(f) || (maskSuffix !== undefined && f.endsWith(`.${maskSuffix}.webm`))
  const webms = files.filter((f) => f.toLowerCase().endsWith('.webm') && !isMask(f)).sort()
  for (const s of SIZE_ORDER) {
    const hit = webms.find((f) => f.toLowerCase() === s)
    if (hit) return hit
  }
  return webms[0] ?? null
}

/** `high.webm` with suffix `mask` is `high.mask.webm`. */
export function maskFor(video: string, suffix: string): string {
  const dot = video.lastIndexOf('.')
  return dot > 0 ? `${video.slice(0, dot)}.${suffix}${video.slice(dot)}` : `${video}.${suffix}`
}

const SIZE_DIVISOR = [
  ['high.webm', 1],
  ['mid.webm', 2],
  ['low.webm', 4],
] as const

/** pack-character.ts rounds every size to an even number of pixels. */
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

/** The sizes of a character in a folder, by the packer's file names. */
export function folderSizes(
  files: string[],
  info: CharacterInfoT,
): { file: string; width: number; height: number }[] {
  return SIZE_DIVISOR.filter(
    ([f]) => files.includes(f) && (!info.tint || files.includes(maskFor(f, info.tint.mask))),
  ).map(([file, d]) => ({
    file,
    width: d === 1 ? info.size.width : even(info.size.width / d),
    height: d === 1 ? info.size.height : even(info.size.height / d),
  }))
}

/** Read one character folder; problems come back as `errors`, never as a throw. */
export function readCharacterFolder(folder: string, name: string): CatalogueEntry {
  const infoFile = join(folder, 'info.json')
  if (!existsSync(infoFile)) return { name, folder, errors: ['info.json: missing'] }
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(infoFile, 'utf8'))
  } catch (e) {
    return { name, folder, errors: [`info.json: not JSON (${(e as Error).message})`] }
  }
  const parsed = parseCharacterInfo(raw)
  if (!parsed.ok) return { name, folder, errors: parsed.errors.map((m) => `info.json: ${m}`) }
  const info = parsed.info
  const files = readdirSync(folder).filter((f) => statSync(join(folder, f)).isFile())
  const video = bestVideo(files, info.tint?.mask)
  if (!video) return { name, folder, errors: ['no .webm video in the folder'] }
  let mask: string | null = null
  if (info.tint) {
    mask = maskFor(video, info.tint.mask)
    if (!files.includes(mask)) {
      return {
        name,
        folder,
        errors: [`info.json declares a tint mask but ${mask} is not in the folder`],
      }
    }
  }
  return { name, folder, info, files, video, mask, sizes: folderSizes(files, info) }
}

/** Every character folder under `dir`, by folder name; an empty list when there is no folder. */
export function listCharacters(dir = charactersDir()): CatalogueEntry[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => statSync(join(dir, f)).isDirectory())
    .sort()
    .map((name) => readCharacterFolder(join(dir, name), name))
}

/**
 * The asset `meta` for a character: the info.json fields, plus duration and alpha from a probe
 * (3.1). Width and height stay info.json's size, whatever file was probed: crops and the ground
 * line are in those pixels, and `variants` gives each file's own size.
 */
export function characterMeta(
  info: CharacterInfoT,
  probe: { width?: number; height?: number; duration?: number; hasAlpha?: boolean } = {},
  variants: { src: string; width: number; height: number }[] = [],
): AssetT['meta'] {
  const ends = Object.values(info.actions).map((a) => a.end)
  return {
    width: info.size.width,
    height: info.size.height,
    duration: probe.duration ?? Math.max(...ends),
    hasAlpha: probe.hasAlpha ?? true,
    fps: info.fps,
    actions: info.actions,
    ...(info.facing ? { facing: info.facing } : {}),
    ...(info.groundY !== undefined ? { groundY: info.groundY } : {}),
    ...(info.seatY !== undefined ? { seatY: info.seatY } : {}),
    ...(info.tint ? { tint: info.tint } : {}),
    ...(variants.length > 0 ? { variants } : {}),
  }
}

/** The asset's `variants`: each size present, its `src` under `prefix` (a folder URL). */
export function variantsFor(
  c: CharacterFolder,
  prefix: string,
): { src: string; width: number; height: number }[] {
  return c.sizes.map((s) => ({ src: `${prefix}${s.file}`, width: s.width, height: s.height }))
}

/** The project asset for a catalogue character, served from the `assets` mount. */
export function catalogueAsset(c: CharacterFolder): AssetT {
  return {
    id: c.name,
    kind: 'character2d',
    src: `assets://characters/${c.name}/${c.video}`,
    meta: characterMeta(c.info, {}, variantsFor(c, `assets://characters/${c.name}/`)),
  }
}

/**
 * The scene with its catalogue characters as they are packed now (WP 2.14). A project keeps a copy
 * of a character's timings, while the video it plays is the catalogue's own: after a new pack the
 * old numbers point at other frames. Null when nothing differs, or when the scene plays an action
 * the character no longer has, so the project still opens.
 */
export function refreshCharacters(
  scene: Scene,
  catalogue: CatalogueEntry[],
): { scene: Scene; names: string[] } | null {
  const names: string[] = []
  const assets = scene.assets.map((a) => {
    const name = /^assets:\/\/characters\/([^/]+)\//.exec(a.src)?.[1]
    const entry = a.kind === 'character2d' && catalogue.find((c) => c.name === name)
    if (!entry || !isUsable(entry)) return a
    const now = { ...a, ...catalogueAsset(entry), id: a.id }
    if (isDeepStrictEqual(now, a)) return a
    names.push(entry.name)
    return now
  })
  if (names.length === 0) return null
  const r = parseScene({ ...scene, assets })
  return r.ok ? { scene: r.scene, names } : null
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

/** What `assets://characters` answers: enough to pick a character and its actions by name. */
export function catalogueSummary(entries: CatalogueEntry[]) {
  return entries.map((e) => {
    if (!isUsable(e)) return { name: e.name, errors: e.errors }
    const actions = Object.fromEntries(
      Object.entries(e.info.actions).map(([n, a]) => [
        n,
        {
          seconds: r3(a.end - a.start),
          loop: r3((a.loop?.end ?? a.end) - (a.loop?.start ?? a.start)),
          ...(a.default ? { default: true } : {}),
          ...(a.speech ? { speaks: true } : {}),
          ...(a.travel ? { crosses: true } : {}),
        },
      ]),
    )
    return {
      name: e.name,
      src: `assets://characters/${e.name}/${e.video}`,
      size: e.info.size,
      fps: e.info.fps,
      ...(e.info.facing ? { facing: e.info.facing } : {}),
      ...(e.info.groundY !== undefined ? { groundY: e.info.groundY } : {}),
      ...(e.info.tint ? { tint: { default: e.info.tint.default, mask: e.mask } } : {}),
      actions,
      sizes: e.sizes.map((s) => `${s.file} ${s.width}x${s.height}`),
      files: e.files,
    }
  })
}
