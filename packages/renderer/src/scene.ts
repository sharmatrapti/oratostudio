import { StaticCanvas, type FabricObject } from 'fabric'
import { gsap } from 'gsap'
import type { ResolvedElement, ResolvedScene } from '@oratostudio/scene-schema'
import { compileElementAnimations } from './animation/compile.js'
import type { ElementInfo, LoadOptions, LoadResult } from './api.js'
import { drawnObjects, type SceneElement } from './elements/base.js'
import { createImage } from './elements/image.js'
import { createShape } from './elements/shape.js'
import { createText } from './elements/text.js'
import { createCharacter } from './elements/character.js'
import { createVideo } from './elements/video.js'
import { loadSceneFonts } from './fonts.js'
import { composite2d } from './transitions/fallback2d.js'
import { GlTransitionRunner } from './transitions/gl.js'
import { planTransitions, transitionAt, type TransitionPlan } from './transitions/index.js'

type Section = ResolvedScene['scenes'][number]

gsap.ticker.lagSmoothing(0)

/**
 * The scene graph (spec 07, section 7): one Fabric StaticCanvas, one object per drawn element
 * (one per fragment for split text), one paused GSAP timeline carrying the compiled
 * animations. `seek(t)` sets the timeline, shows the elements whose global time window
 * contains t inside the active section, applies their animation state, advances elements
 * with their own clock (video), and renders. No requestAnimationFrame, no clock.
 */
export class SceneGraph {
  readonly canvas: StaticCanvas
  private scene: ResolvedScene | null = null
  private elements_: SceneElement[] = []
  private timeline = gsap.timeline({ paused: true })
  private time = 0
  private plans = new Map<string, TransitionPlan>()
  private gl: GlTransitionRunner | null = null
  private buffers: [HTMLCanvasElement, HTMLCanvasElement] | null = null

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

  /** The resolved scene the page holds, or null before the first load. */
  get resolved(): ResolvedScene | null {
    return this.scene
  }

  /** Bounding boxes of the visible elements as drawn at the last seek (overlay). */
  visibleBoxes(): { id: string; x: number; y: number; w: number; h: number }[] {
    const out: { id: string; x: number; y: number; w: number; h: number }[] = []
    for (const el of this.elements_) {
      if (!el.visible) continue
      let x0 = Infinity
      let y0 = Infinity
      let x1 = -Infinity
      let y1 = -Infinity
      for (const o of drawnObjects(el)) {
        o.setCoords()
        const r = o.getBoundingRect()
        x0 = Math.min(x0, r.left)
        y0 = Math.min(y0, r.top)
        x1 = Math.max(x1, r.left + r.width)
        y1 = Math.max(y1, r.top + r.height)
      }
      out.push({ id: el.id, x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
    }
    return out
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
        visible: el.visible ?? false,
        left: o.left,
        top: o.top,
        width: o.width,
        height: o.height,
        scaleX: o.scaleX,
        scaleY: o.scaleY,
        cropX: o.cropX ?? 0,
        cropY: o.cropY ?? 0,
        parts: el.parts?.length ?? 1,
        ...(el.frames ? { frames: el.frames() } : {}),
      }
    })
  }

  async load(scene: ResolvedScene, baseUrl: string, opts: LoadOptions = {}): Promise<LoadResult> {
    this.scene = scene
    for (const el of this.elements_) el.dispose?.()
    this.elements_ = []
    this.canvas.clear()
    const frame = { width: scene.settings.width, height: scene.settings.height }
    this.canvas.setDimensions(frame)
    this.timeline.kill()
    this.timeline = gsap.timeline({ paused: true })

    const fonts = await loadSceneFonts(scene, baseUrl)

    // Transitions (WP 1.3): WebGL is only touched when the scene has a boundary to draw.
    const hasTransitions = scene.scenes.some((s) => s.index > 0 && s.transitionIn)
    if (hasTransitions) this.gl ??= new GlTransitionRunner()
    const webgl = this.gl
      ? { available: this.gl.available, software: this.gl.software, renderer: this.gl.renderer }
      : { available: false, software: false, renderer: '' }
    const planned = planTransitions(scene, webgl, opts.transitions ?? 'auto')
    this.plans = planned.plans
    for (const plan of this.plans.values()) if (plan.path === 'gl') this.gl!.prepare(plan.glName)

    // Media loads in parallel; z-order is the element order within each section.
    const made = await Promise.all(
      scene.scenes.flatMap((sec) =>
        sec.elements.map(async (e) => {
          const m = await this.create(e, scene, baseUrl)
          if (!m) return null
          const drawn = drawnObjects(m)
          if (e.source.opacity !== undefined) for (const o of drawn) o.opacity = e.source.opacity
          // Compiled after the object's resting pose is final (spec 3.3).
          const compile = (o: FabricObject[]) =>
            compileElementAnimations(e, o, this.timeline, frame)
          const animator = compile(m.parts ?? [m.object])
          const backing = m.backing ? compile([m.backing]) : null
          if (animator && backing) {
            m.animator = {
              targets: [...backing.targets, ...animator.targets],
              apply() {
                backing.apply()
                animator.apply()
              },
            }
          } else if (animator) m.animator = animator
          return m
        }),
      ),
    )
    this.elements_ = made.filter((m): m is SceneElement => m !== null)
    let assets = 0
    for (const m of this.elements_) {
      for (const o of drawnObjects(m)) this.canvas.add(o)
      if (m.object.type === 'image') assets++
    }
    await this.seek(0)
    return {
      fonts,
      assets,
      elements: this.elements_.length,
      transitions: [...this.plans.values()].map((p) => ({
        sceneId: p.sceneId,
        name: p.name,
        path: p.path,
      })),
      warnings: planned.warnings,
    }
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
      case 'character2d':
        return createCharacter(e, scene, baseUrl)
      default:
        // audio: never drawn (spec 3.2); captions: Stage 3.
        return null
    }
  }

  /** The section drawn at global time t: the last one that has started. */
  private activeSection(t: number): Section | null {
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
    const crossing = transitionAt(scene, t)
    const plan = crossing ? this.plans.get(scene.scenes[crossing.toIndex]!.id) : undefined
    if (!crossing || !plan) {
      await this.drawSection(this.activeSection(t), t)
      return
    }
    // A scene boundary (spec 07, section 7): each scene drawn alone at the same t into its
    // own buffer, then the two composited onto the stage by the planned path.
    const size = this.size
    const [a, b] = this.ensureBuffers(size)
    await this.drawSection(scene.scenes[crossing.fromIndex]!, t)
    copyInto(a, this.el)
    await this.drawSection(scene.scenes[crossing.toIndex]!, t)
    copyInto(b, this.el)
    const ctx = this.el.getContext('2d')!
    if (plan.path === '2d') {
      const bg = scene.settings.transparent ? '' : scene.settings.background
      composite2d(ctx, plan.kind, a, b, crossing.progress, size, bg)
    } else {
      const out = this.gl!.render(plan.glName, plan.params, a, b, crossing.progress, size)
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, size.width, size.height)
      ctx.drawImage(out, 0, 0)
      ctx.restore()
    }
  }

  /** Draw one section alone at t: its background, its elements in their windows. */
  private async drawSection(section: Section | null, t: number): Promise<void> {
    const scene = this.scene!
    const bg = scene.settings.transparent ? '' : (section?.background ?? scene.settings.background)
    this.canvas.backgroundColor = bg
    const updates: Promise<void>[] = []
    for (const el of this.elements_) {
      const visible = section?.id === el.sceneId && el.start <= t && t < el.end
      el.visible = visible
      for (const o of drawnObjects(el)) o.visible = visible
      if (!visible) continue
      el.restLeft ??= el.object.left
      el.animator?.apply()
      if (el.shiftAt) {
        // An animation has just put the object in its place; without one it is where we left it.
        const left = el.animator ? el.object.left : el.restLeft
        el.object.set('left', left + el.shiftAt(t))
        el.object.setCoords()
      }
      if (el.updateAtTime) updates.push(el.updateAtTime(t))
    }
    await Promise.all(updates)
    this.canvas.renderAll()
  }

  private ensureBuffers(size: { width: number; height: number }) {
    this.buffers ??= [document.createElement('canvas'), document.createElement('canvas')]
    for (const c of this.buffers) {
      if (c.width !== size.width || c.height !== size.height) {
        c.width = size.width
        c.height = size.height
      }
    }
    return this.buffers
  }
}

function copyInto(target: HTMLCanvasElement, source: HTMLCanvasElement): void {
  const ctx = target.getContext('2d')!
  ctx.clearRect(0, 0, target.width, target.height)
  ctx.drawImage(source, 0, 0)
}
