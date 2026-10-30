// The controlled vocabulary (D4, spec 07 section 3.4). Words are first-class values; every list
// here is a zod enum in scene.ts and feeds nearest() for corrective error messages.

export const ASPECTS = ['16:9', '9:16', '1:1', 'custom'] as const
export type Aspect = (typeof ASPECTS)[number]

export const SLOT_NAMES = [
  'title-top',
  'title-center',
  'lower-third',
  'caption',
  'corner-tl',
  'corner-tr',
  'corner-bl',
  'corner-br',
  'split-left',
  'split-right',
  'character-left',
  'character-right',
  'full-bleed',
] as const
export type SlotName = (typeof SLOT_NAMES)[number]

export const ANCHORS = [
  'top-left',
  'top-center',
  'top-right',
  'center-left',
  'center',
  'center-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
] as const
export type Anchor = (typeof ANCHORS)[number]

export const ALIGNS = ['left', 'center', 'right'] as const
export type Align = (typeof ALIGNS)[number]

/** Sides for `placement.alignTo` (FR-13): `center` is horizontal, `middle` vertical. */
export const ALIGN_SIDES = ['left', 'right', 'top', 'bottom', 'center', 'middle'] as const
export type AlignSide = (typeof ALIGN_SIDES)[number]

export const FITS = ['cover', 'contain'] as const
export type Fit = (typeof FITS)[number]

export const SIZE_WORDS = ['xs', 's', 'm', 'l', 'xl', 'xxl'] as const
export type SizeWord = (typeof SIZE_WORDS)[number]
/** One step from the current size; an edit operation, never persisted in scene.json. */
export const RELATIVE_SIZE_WORDS = ['larger', 'smaller'] as const
/** Multiplier on the role's base size. */
export const SIZE_STEPS: Record<SizeWord, number> = {
  xs: 0.5,
  s: 0.75,
  m: 1,
  l: 1.25,
  xl: 1.5,
  xxl: 2,
}

export const TEXT_ROLES = ['title', 'subtitle', 'body', 'caption', 'label'] as const
export type TextRole = (typeof TEXT_ROLES)[number]
/** Base font size per role in px at 1080 frame height, and the minimum the fitter may shrink to. */
export const TYPE_SCALE: Record<TextRole, { base: number; min: number; weight: number }> = {
  title: { base: 96, min: 56, weight: 700 },
  subtitle: { base: 56, min: 36, weight: 500 },
  body: { base: 40, min: 28, weight: 400 },
  caption: { base: 36, min: 26, weight: 600 },
  label: { base: 28, min: 20, weight: 500 },
}

export const ELEMENT_TYPES = [
  'text',
  'image',
  'shape',
  'video',
  'audio',
  'character2d',
  'captions',
] as const
export type ElementType = (typeof ELEMENT_TYPES)[number]

export const ASSET_KINDS = ['image', 'video', 'audio', 'font', 'character2d', 'lottie'] as const
export type AssetKind = (typeof ASSET_KINDS)[number]

export const SHAPES = ['rect', 'rounded'] as const
export type ShapeName = (typeof SHAPES)[number]

export const COLOR_TOKENS = ['brand', 'accent', 'fg', 'bg', 'muted', 'white', 'black'] as const
export type ColorToken = (typeof COLOR_TOKENS)[number]

export const PALETTE_DEFAULTS = {
  brand: '#1F6FEB',
  accent: '#F5A623',
  fg: '#FFFFFF',
  bg: '#0B1021',
  muted: '#8B95A7',
} as const

const IN_OUT_BASES = [
  'fade',
  'slide-left',
  'slide-right',
  'slide-top',
  'slide-bottom',
  'scale-up',
  'scale-down',
  'rotate',
  'blur',
] as const
const PRESET_VARIANTS = ['', '-back', '-bounce', '-elastic'] as const

/** `fade`, `slide-left-bounce`, ... : every base with every variant suffix. */
export const IN_OUT_PRESETS = IN_OUT_BASES.flatMap((b) =>
  PRESET_VARIANTS.map((v) => `${b}${v}`),
) as readonly string[] as readonly [string, ...string[]]
export const LOOP_PRESETS = ['pulse', 'float', 'bob', 'swing', 'blink'] as const
export const ANIMATION_TYPES = ['in', 'out', 'loop'] as const
export type AnimationType = (typeof ANIMATION_TYPES)[number]

export const TRANSITIONS = [
  'cut',
  'fade',
  'crossfade',
  'wipe-left',
  'wipe-right',
  'wipe-up',
  'wipe-down',
  'crosszoom',
] as const
export type TransitionName = (typeof TRANSITIONS)[number]

const EASE_FAMILIES = [
  'power1',
  'power2',
  'power3',
  'power4',
  'back',
  'elastic',
  'bounce',
  'expo',
  'sine',
  'circ',
]
export const EASES = [
  'linear',
  'none',
  ...EASE_FAMILIES.flatMap((f) => [`${f}.in`, `${f}.out`, `${f}.inOut`]),
] as readonly string[] as readonly [string, ...string[]]

/**
 * Synonyms Claude or a user is likely to say, mapped to the vocabulary word. Used by nearest()
 * before edit distance, so `bottom -> lower-third` wins over any spelling match.
 */
export const SYNONYMS: Readonly<Record<string, string>> = {
  // slots
  bottom: 'lower-third',
  'lower third': 'lower-third',
  'lower-thirds': 'lower-third',
  top: 'title-top',
  heading: 'title-top',
  center: 'title-center',
  centre: 'title-center',
  middle: 'title-center',
  'top right': 'corner-tr',
  'top-right': 'corner-tr',
  'top left': 'corner-tl',
  'top-left': 'corner-tl',
  'bottom right': 'corner-br',
  'bottom-right': 'corner-br',
  'bottom left': 'corner-bl',
  'bottom-left': 'corner-bl',
  left: 'split-left',
  right: 'split-right',
  'left half': 'split-left',
  'right half': 'split-right',
  background: 'full-bleed',
  fullscreen: 'full-bleed',
  'full screen': 'full-bleed',
  subtitles: 'caption',
  // sizes
  tiny: 'xs',
  small: 's',
  medium: 'm',
  normal: 'm',
  large: 'l',
  big: 'l',
  huge: 'xxl',
  giant: 'xxl',
  bigger: 'larger',
  // animations
  'zoom-in': 'scale-up',
  'zoom in': 'scale-up',
  zoom: 'scale-up',
  grow: 'scale-up',
  'zoom-out': 'scale-down',
  'zoom out': 'scale-down',
  shrink: 'scale-down',
  'fade-in': 'fade',
  'fade in': 'fade',
  fadein: 'fade',
  'fade-out': 'fade',
  'slide-up': 'slide-top',
  'slide up': 'slide-top',
  'slide-down': 'slide-bottom',
  'slide down': 'slide-bottom',
  'from the top': 'slide-top',
  'from the left': 'slide-left',
  'from the right': 'slide-right',
  'from the bottom': 'slide-bottom',
  spin: 'rotate',
  breathe: 'pulse',
  hover: 'float',
  wobble: 'swing',
  flash: 'blink',
  // transitions
  dissolve: 'crossfade',
  'cross-fade': 'crossfade',
  'cross fade': 'crossfade',
  none: 'cut',
  hard: 'cut',
  'zoom transition': 'crosszoom',
  // colours
  primary: 'brand',
  secondary: 'accent',
  foreground: 'fg',
  text: 'fg',
  grey: 'muted',
  gray: 'muted',
}
