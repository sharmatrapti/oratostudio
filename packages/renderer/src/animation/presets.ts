import {
  Preset,
  presetKey,
  splitPresetName,
  type AnimationType,
  type PresetT,
} from '@oratostudio/scene-schema'

// Every preset file under packages/assets/presets/animations, inlined into the single-file
// page by Vite (spec 07, sections 3.3 and 7) and validated once at startup.
const files = import.meta.glob('../../../assets/presets/animations/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, unknown>

const presets = new Map<string, PresetT>()
for (const [path, json] of Object.entries(files)) {
  const stem = path.slice(path.lastIndexOf('/') + 1).replace(/\.json$/, '')
  const p = Preset.parse(json)
  if (presetKey(p.type, p.name) !== stem) {
    throw new Error(`preset file ${stem}.json declares ${p.type} ${p.name}`)
  }
  presets.set(stem, p)
}

/** The preset behind a vocabulary name; the `-back -bounce -elastic` suffix is ignored here. */
export function findPreset(type: AnimationType, name: string): PresetT {
  const { base } = splitPresetName(name)
  const p = presets.get(presetKey(type, base))
  if (!p) throw new Error(`unknown ${type} preset "${name}"`)
  return p
}

/** `in-fade`, `loop-pulse`, ... sorted. */
export function presetKeys(): string[] {
  return [...presets.keys()].sort()
}
