// @oratostudio/scene-schema
// Scene schema (zod), vocabulary, nearest-value errors, slot tables and resolveScene() (WP 0.2).

export const packageName = '@oratostudio/scene-schema'

export * from './vocabulary.js'
export { editDistance, nearest, unknownWordMessage } from './nearest.js'
export type { Nearest } from './nearest.js'
export { CSS_COLORS, COLOR_WORDS, isColor, resolveColor } from './colors.js'
export type { Palette } from './colors.js'
export {
  parseTiming,
  timingRefId,
  describeTiming,
  checkTimingGraph,
  TIMING_SYNTAX,
  DURATION_SYNTAX,
} from './timing.js'
export type { TimingRef, TimedItem, TimingProblem } from './timing.js'
export {
  SLOT_TABLES,
  FRAME_SIZES,
  SAFE_PCT,
  TITLE_SAFE_PCT,
  slotTableFor,
  slotToPx,
} from './slots.js'
export type { SlotBoxPct, SlotTable, PxBox } from './slots.js'
export {
  SceneSchema,
  Element,
  TextElement,
  ImageElement,
  ShapeElement,
  VideoElement,
  AudioElement,
  Character2dElement,
  CaptionsElement,
  Asset,
  SceneSection,
  Settings,
  Palette as PaletteSchema,
  Placement,
  Animation,
  Transition,
  Timeline,
  Timing,
  Duration,
  Color,
  Id,
  Pct,
  parseScene,
  validateScene,
  formatIssues,
  SceneValidationError,
} from './scene.js'
export type {
  Scene,
  SceneInput,
  SceneSettings,
  SceneSectionT,
  ElementT,
  DrawnElementT,
  AudioElementT,
  AssetT,
  PlacementT,
  AnimationT,
  ParseResult,
} from './scene.js'
export {
  Preset,
  PresetPropertyTrack,
  Keyframe,
  KeyframeValue,
  PRESET_PROPERTIES,
  PRESET_VARIANTS,
  REST,
  presetKey,
  splitPresetName,
  variantEase,
  keyframeValue,
  TRANSITION_2D,
  TransitionPreset,
  TransitionPresets,
} from './presets.js'
export type {
  PresetT,
  KeyframeT,
  PresetProperty,
  PresetVariant,
  Transition2d,
  TransitionPresetT,
} from './presets.js'
export { sceneJsonSchema, elementJsonSchema } from './jsonSchema.js'
export { mockMeasure, glyphFactor } from './measure.js'
export type { MeasureFn, MeasureSpec, TextMetrics } from './measure.js'
export { resolveScene, ResolveError } from './resolve.js'
export type {
  ResolveOptions,
  ResolvedScene,
  ResolvedSceneSection,
  ResolvedElement,
  ResolvedAudio,
  TextLayout,
} from './resolve.js'
