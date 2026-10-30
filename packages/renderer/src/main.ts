// Render page entry (spec 07, section 7). Exposes window.renderer to the render host.
import type { LoadOptions, ProbeResult, Renderer, ResolvedScene } from './api.js'
import { loadBundledFonts } from './fonts.js'
import { contactSheet, preview } from './contactSheet.js'
import { measureTexts } from './measure.js'
import { drawOverlay } from './overlay.js'
import { capturePng, captureRgba, toBase64 } from './capture.js'
import { RawStreamer, WebCodecsEncoder, type Stage } from './encode.js'
import { probe } from './probe.js'
import { SceneGraph } from './scene.js'

const graph = new SceneGraph(document.getElementById('stage') as HTMLCanvasElement)

const stage: Stage = {
  canvas: () => graph.element,
  seek: (t) => graph.seek(t),
}
const encoder = new WebCodecsEncoder(stage)
const raw = new RawStreamer(stage)

const renderer: Renderer = {
  get size() {
    return graph.size
  },
  get duration() {
    return graph.duration
  },
  load: (scene: ResolvedScene, baseUrl: string, opts?: LoadOptions) =>
    graph.load(scene, baseUrl, opts),
  seek: (t) => graph.seek(t),
  elements: () => graph.elements(),
  async measureText(specs, baseUrl) {
    await loadBundledFonts(new Set(specs.map((s) => s.font)), baseUrl)
    return measureTexts(specs)
  },
  overlay(opts = {}) {
    drawOverlay(graph, opts)
  },
  preview: (opts) => preview(graph, opts),
  contactSheet: (opts) => contactSheet(graph, opts),
  async capture(kind) {
    return kind === 'png' ? capturePng(graph.element) : captureRgba(graph.element)
  },
  async captureBase64() {
    return toBase64(await capturePng(graph.element))
  },
  probe: (): Promise<ProbeResult> => probe(stage, graph.currentTime),
  encode: {
    start: (cfg) => encoder.start(cfg),
    frame: (t) => encoder.frame(t),
    finish: () => encoder.finish(),
  },
  raw: {
    start: (wsUrl, fps) => raw.start(wsUrl, fps),
    frame: (t) => raw.frame(t),
    finish: () => raw.finish(),
  },
}

window.renderer = renderer
// For debugging from Playwright only; not part of the host contract.
;(window as unknown as { __graph: SceneGraph }).__graph = graph
