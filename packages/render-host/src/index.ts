// @oratostudio/render-host
// Playwright launch, probe, asset server, encode ladder (WP 0.4), scene loading and
// render_video (WP 1.0), with the audio graph and final mux since WP 1.5.

export const packageName = '@oratostudio/render-host'

export { checkNvenc, ffmpegVersion, findFfmpeg, findFfprobe } from './ffmpeg.js'
export type { NvencCheck, ToolLocation } from './ffmpeg.js'
export { probeMedia } from './mediaInfo.js'
export type { MediaInfo, VideoStreamInfo } from './mediaInfo.js'
export { startAssetServer } from './assetServer.js'
export type { AssetServer } from './assetServer.js'
export { CHROME_ARGS, launchBrowser, isSoftwareWebgl, readWebglRenderer } from './browser.js'
export type { BrowserMode, LaunchedBrowser } from './browser.js'
export {
  ASSETS_MOUNT,
  PROJECT_MOUNT,
  assetsDir,
  openSession,
  rendererDistDir,
  sceneHash,
} from './session.js'
export type { RenderSession, SessionOptions } from './session.js'
export { runProbe, writeProbe } from './probe.js'
export type { HostProbeResult } from './probe.js'
export { frameLoop, frameCount } from './frameLoop.js'
export { renderWebCodecs } from './encode/rung1-webcodecs.js'
export type { RenderOutcome, WebCodecsRenderOptions } from './encode/rung1-webcodecs.js'
export { renderRawFfmpeg } from './encode/rung3-ffmpeg.js'
export type { FfmpegRenderOptions } from './encode/rung3-ffmpeg.js'
export { renderThroughRung, renderWithLadder } from './ladder.js'
export type { LadderOptions } from './ladder.js'
export { demoScene, resolvedDemoScene } from './demoScene.js'
export type { DemoSceneOptions } from './demoScene.js'
export { bitrateFor, outputSize, renderVideo, resolveAtSize } from './renderVideo.js'
export { measureInPage, measureKey, resolveAtSizeWithPage, resolveWithPage } from './measure.js'
export type { PageResolve } from './measure.js'
export { previewFrame, previewSheet, previewSize } from './preview.js'
export type { FrameOptions, PreviewResult, PreviewTiming, SheetOptions } from './preview.js'
export type { RenderQuality, RenderVideoOptions, RenderVideoResult } from './renderVideo.js'
export type * from './pageApi.js'
export {
  assetFile,
  audioSources,
  ensureStem,
  stemArgs,
  stemKey,
  SAMPLE_RATE,
} from './audio/stems.js'
export type { AudioSource, Stem } from './audio/stems.js'
export {
  LOUDNORM,
  loudnormPass2,
  measureLoudness,
  mixArgs,
  mixStems,
  parseLoudnorm,
} from './audio/mix.js'
export type { LoudnormMeasure } from './audio/mix.js'
export type { Loudness } from './audio/mix.js'
export { speechInFile } from './audio/speech.js'
export { muxArgs, muxAudio } from './audio/mux.js'
export { hasAudioStream } from './mediaInfo.js'
export type { AudioReport } from './renderVideo.js'
