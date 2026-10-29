import { StaticCanvas } from 'fabric'
import { gsap } from 'gsap'
import type { ResolvedElement, ResolvedScene } from '@oratostudio/scene-schema'
import type { LoadResult } from './api.js'
import { createText } from './elements/text.js'
import type { SceneElement } from './elements/base.js'
import { loadFonts } from './fonts.js'

gsap.ticker.lagSmoothing(0)

/**
 * The scene graph (spec 07, section 7): one Fabric StaticCanvas, one object per drawn element,
 * one paused GSAP timeline. `seek(t)` sets the timeline, shows the elements whose global time
 * window contains t inside the active section, and renders. No requestAnimationFrame, no clock.
 */
export class SceneGraph {
  readonly canvas: StaticCanvas
  private scene: ResolvedScene | null = null
  private elements: SceneElement[] = []
  private timeline = gsap.timeline({ paused: true })
  private time = 0

  constructor(private readonly el: HTMLCanvasElement) {
    // Ask for a context that tolerates getImageData before Fabric grabs the same one.
    el.getContext('2d', { willReadFrequently: true })
    this.canvas = new StaticCanvas(el, {
      width: 1920,
      height: 1080,
      renderOnAddRemove: false,
      enableRetinaScaling: false,
      backgroundColor: '#000000',
    })
  }

  get element(): HTMLCanvasElement {
    return this.el
  }

  get size(): { width: number; height: number } {
    return { width: this.el.width, height: this.el.height }
  }

  get duration(): number {
    return this.scene?.duration ?? 0
  }

  get currentTime(): number {
    return this.time
  }

  async load(scene: ResolvedScene, baseUrl: string): Promise<LoadResult> {
    this.scene = scene
    this.canvas.clear()
    this.canvas.setDimensions({ width: scene.settings.width, height: scene.settings.height })
    this.timeline.kill()
    this.timeline = gsap.timeline({ paused: true })

    const families = new Set<string>()
    for (const sec of scene.scenes) {
      for (const e of sec.elements) if (e.text) families.add(e.text.font)
    }
    const fonts = await loadFonts(families, baseUrl)

    this.elements = []
    for (const sec of scene.scenes) {
      for (const e of sec.elements) {
        const made = this.create(e, scene)
        if (!made) continue
        this.elements.push(made)
        this.canvas.add(made.object)
      }
    }
    await this.seek(0)
    return { fonts, assets: 0, elements: this.elements.length }
  }

  private create(e: ResolvedElement, scene: ResolvedScene): SceneElement | null {
    switch (e.type) {
      case 'text':
        return createText(e, scene)
      default:
        // image, shape, video: WP 1.1; character2d: Stage 2.
        return null
    }
  }

  /** The section drawn at global time t: the last one that has started. */
  private activeSection(t: number): ResolvedScene['scenes'][number] | null {
    const scene = this.scene
    if (!scene) return null
    let active = scene.scenes[0] ?? null
    for (const sec of scene.scenes) if (sec.start <= t) active = sec
    return active
  }

  async seek(t: number): Promise<void> {
    this.time = t
    this.timeline.seek(t, false)
    const scene = this.scene
    if (!scene) return
    const active = this.activeSection(t)
    const bg = scene.settings.transparent ? '' : (active?.background ?? scene.settings.background)
    this.canvas.backgroundColor = bg
    for (const el of this.elements) {
      const visible = active?.id === el.sceneId && el.start <= t && t < el.end
      el.object.visible = visible
      if (visible && el.updateAtTime) await el.updateAtTime(t)
    }
    this.canvas.renderAll()
  }
}
