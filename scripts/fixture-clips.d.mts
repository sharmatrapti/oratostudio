export const COUNTER: {
  width: number
  height: number
  fps: number
  seconds: number
  boxX0: number
  boxStep: number
  boxY: number
  boxSize: number
  bits: number
}
export const ALPHABOX: {
  width: number
  height: number
  seconds: number
  box: { x: number; y: number; w: number; h: number }
}
export function makeGeneratedClips(genDir: string): void
export function ensureGeneratedClips(genDir: string): string
export const AUDIO_FIXTURES: {
  tone440: { file: string; frequency: number; seconds: number }
  tone660: { file: string; frequency: number; seconds: number }
  clipWithSound: { file: string; frequency: number; seconds: number }
}
export function makeAudioFixtures(genDir: string): void
export function ensureAudioFixtures(genDir: string): string
