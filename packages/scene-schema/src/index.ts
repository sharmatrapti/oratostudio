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
export {
  CharacterAction,
  CharacterTravel,
  CharacterInfo,
  CharacterError,
  parseCharacterInfo,
  defaultAction,
  actionCrop,
  buildSpriteTimeline,
  speakingActions,
  travelAt,
  walkingActions,
  walkIssues,
  type WalkReach,
  spriteFrameAt,
  onePassDuration,
  pickCharacterFile,
} from './character.js'
export type {
  CharacterActionT,
  CharacterInfoT,
  CharacterInfoResult,
  ActionSpec,
  SegmentKind,
  SpriteSegment,
  PlacedAction,
  SpriteTimeline,
  SpriteFrame,
  CharacterFile,
} from './character.js'
export { sceneJsonSchema, elementJsonSchema } from './jsonSchema.js'
export { mockMeasure } from './measure.js'
export {
  fitText,
  fitLadder,
  tableMeasure,
  textHeight,
  FABRIC_FONT_SIZE_MULT,
} from './layout/fit.js'
export type { FitInput, FitResult } from './layout/fit.js'
export {
  lint,
  lintScene,
  sampleTimes,
  sectionAt,
  uniqueIssues,
  describeIssue,
  summarize,
  contrastRatio,
} from './layout/lint.js'
export type { LayoutIssue, LayoutReport, Side } from './layout/lint.js'
export {
  OpError,
  findElement,
  mergePatch,
  patchElement,
  addElement,
  removeElement,
  setSettings,
  resize,
  nudge,
  moveTo,
  alignTo,
  stack,
  GAP_WORDS,
} from './layout/ops.js'
export type { SizeChange, GapWord } from './layout/ops.js'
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
export { findSpeech, MIN_GAP } from './speech.js'
export type { SpeechRange } from './speech.js'
