export interface FixtureBox {
  x: number
  y: number
  w: number
  h: number
}
export const CHARACTER: {
  file: string
  maskFile: string
  width: number
  height: number
  fps: number
  seconds: number
  groundY: number
  body: FixtureBox
  jacket: FixtureBox
  nose: FixtureBox
  bits: { x0: number; step: number; y: number; size: number; count: number }
  colors: {
    idle: [number, number, number]
    wave: [number, number, number]
    talk: [number, number, number]
    nose: [number, number, number]
    jacket: [number, number, number]
  }
  info: {
    name: string
    fps: number
    size: { width: number; height: number }
    facing: 'right'
    groundY: number
    tint: { mask: string; default: string }
    actions: Record<
      string,
      {
        start: number
        end: number
        loop: { start: number; end: number }
        crop?: { x: number; y: number; width: number; height: number }
        default?: boolean
      }
    >
  }
}
export function makeCharacterFixture(genDir: string): void
export function ensureCharacterFixture(genDir: string): string
export const SOURCE: {
  base: number
  groundY: number
  actions: Record<string, { frames: [number, number]; loop: [number, number]; default?: boolean }>
  arm: FixtureBox
  mouth: FixtureBox
  colors: { arm: [number, number, number]; mouth: [number, number, number] }
}
export function sourceActionsYaml(size: number, name?: string): string
export function makeCharacterSource(
  dir: string,
  opts?: { size?: number; plant?: 'seam' | 'jump' | 'loop' | null; soft?: boolean },
): string
