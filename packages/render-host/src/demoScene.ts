import {
  resolveScene,
  validateScene,
  type ResolvedScene,
  type Scene,
} from '@oratostudio/scene-schema'

// A small scene for the probe, the CLI demo and the ladder test: a title in the centre and a
// time stamp label in a corner, so every frame differs and the encoders have real work.

export interface DemoSceneOptions {
  width?: number
  height?: number
  /** Seconds. Default 4. */
  duration?: number
  title?: string
}

export function demoScene(opts: DemoSceneOptions = {}): Scene {
  const width = opts.width ?? 1920
  const height = opts.height ?? 1080
  const duration = opts.duration ?? 4
  // One label per second so the picture changes over time without animations (WP 1.2).
  const stamps = Array.from({ length: Math.ceil(duration) }, (_, i) => ({
    id: `stamp${i}`,
    type: 'text' as const,
    text: `t = ${i} s`,
    role: 'label' as const,
    color: 'muted',
    timeline: { start: i, duration: Math.min(1, duration - i) },
    placement: { slot: 'corner-bl' as const },
  }))
  return validateScene({
    version: 1,
    settings: { aspect: 'custom', width, height },
    scenes: [
      {
        id: 'demo',
        duration,
        elements: [
          {
            id: 'title',
            type: 'text',
            text: opts.title ?? 'Oratostudio',
            role: 'title',
            timeline: { start: 0, duration: 'until end' },
            placement: { slot: 'title-center' },
          },
          ...stamps,
        ],
      },
    ],
  })
}

export function resolvedDemoScene(opts: DemoSceneOptions = {}): ResolvedScene {
  return resolveScene(demoScene(opts))
}
