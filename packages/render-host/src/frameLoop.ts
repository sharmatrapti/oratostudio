/**
 * The one frame loop every rung shares (spec 8.3): visit frames in order, `seek` then encode or
 * capture, never driven by requestAnimationFrame. Returns wall-clock milliseconds.
 */
export async function frameLoop(
  frames: number,
  fps: number,
  step: (t: number, index: number) => Promise<void>,
): Promise<number> {
  const t0 = performance.now()
  for (let i = 0; i < frames; i++) {
    await step(i / fps, i)
  }
  return performance.now() - t0
}

export function frameCount(seconds: number, fps: number): number {
  return Math.round(seconds * fps)
}
