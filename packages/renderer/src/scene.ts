import { StaticCanvas, type FabricObject } from 'fabric'
import { gsap } from 'gsap'
import type { ResolvedElement, ResolvedScene } from '@oratostudio/scene-schema'
import type { ElementInfo, LoadResult } from './api.js'
import type { SceneElement } from './elements/base.js'
import { createImage } from './elements/image.js'
import { createShape } from './elements/shape.js'
import { createText } from './elements/text.js'
import { createVideo } from './elements/video.js'
import { loadSceneFonts } from './fonts.js'

gsap.ticker.lagSmoothing(0)

/**
 * The scene graph (spec 07, section 7): one Fabric StaticCanvas, one object per drawn element,
 * one paused GSAP timeline. `seek(t)` sets the timeline, shows the elements whose global time
 * window contains t inside the active section, advances elements with their own clock
 * (video), and renders. No requestAnimationFrame, no clock.
 */
export class SceneGraph {
  readonly canvas: StaticCanvas
  private scene: ResolvedScene | null = null
  private elements_: SceneElement[] = []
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

  elements(): ElementInfo[] {
    return this.elements_.map((el) => {
      const o = el.object as FabricObject & { cropX?: number; cropY?: number }
      return {
        id: el.id,
        sceneId: el.sceneId,
        kind: o.type,
        start: el.start,
        end: el.end,
        visible: o.visible,
        left: o.left,
        top: o.top,
        width: o.width,
        height: o.height,
        scaleX: o.scaleX,
        scaleY: o.scaleY,
        cropX: o.cropX ?? 0,
        cropY: o.cropY ?? 0,
      }
    })
  }

  async load(scene: ResolvedScene, baseUrl: string): Promise<LoadResult> {
    this.scene = scene
    this.canvas.clear()
    this.canvas.setDimensions({ width: scene.settings.width, height: scene.settings.height })
    this.timeline.kill()
    this.timeline = gsap.timeline({ paused: true })

    const fonts = await loadSceneFonts(scene, baseUrl)

    // Media loads in parallel; z-order is the element order within each section.
    const made = await Promise.all(
      scene.scenes.flatMap((sec) => sec.elements.map((e) => this.create(e, scene, baseUrl))),
    )
    this.elements_ = made.filter((m): m is SceneElement => m !== null)
    for (const m of this.elements_) this.canvas.add(m.object)
    const assets = this.elements_.filter((m) => m.object.type === 'image').length
    await this.seek(0)
    return { fonts, assets, elements: this.elements_.length }
  }

  private async create(
    e: ResolvedElement,
    scene: ResolvedScene,
    baseUrl: string,
  ): Promise<SceneElement | null> {
    switch (e.type) {
      case 'text':
        return createText(e, scene)
      case 'image':
        return createImage(e, scene, baseUrl)
      case 'shape':
        return createShape(e, scene)
      case 'video':
        return createVideo(e, scene, baseUrl)
      default:
        // audio: never drawn (spec 3.2); character2d: Stage 2; captions: Stage 3.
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
    const updates: Promise<void>[] = []
    for (const el of this.elements_) {
      const visible = active?.id === el.sceneId && el.start <= t && t < el.end
      el.object.visible = visible
      if (visible && el.updateAtTime) updates.push(el.updateAtTime(t))
    }
    await Promise.all(updates)
    this.canvas.renderAll()
  }
}
