import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  checkNvenc,
  ffmpegVersion,
  findFfmpeg,
  type NvencCheck,
  type ToolLocation,
} from './ffmpeg.js'
import type { PageProbeResult } from './pageApi.js'
import type { RenderSession } from './session.js'

// render_probe (D2, spec 8.2): what the page reports about GPU and WebCodecs, plus what the
// host knows about Chrome, its launch mode, and ffmpeg's NVENC. Written to renders/probe.json.

export interface HostProbeResult {
  takenAt: string
  platform: string
  browser: {
    mode: RenderSession['mode']
    chromeVersion: string
    webglRenderer: string
    softwareWebgl: boolean
  }
  page: PageProbeResult
  ffmpeg: {
    path: string
    source: ToolLocation['source']
    version: string
    nvenc: NvencCheck
  }
  /** The rung `render_video` would take by default on this machine. */
  defaultRung: 1 | 2 | 3
  rungNotes: string[]
}

export async function runProbe(session: RenderSession): Promise<HostProbeResult> {
  const page = await session.page.evaluate(() => window.renderer.probe())
  const ff = findFfmpeg()
  const nvenc = checkNvenc(ff.path)

  const notes: string[] = []
  let defaultRung: 1 | 2 | 3 = 3
  if (page.videoEncoder.available && page.videoEncoder.hardwareConfigSupported) {
    defaultRung = 1
    notes.push('rung 1: hardware VideoEncoder config supported in the page')
  } else if (page.videoEncoder.available && page.videoEncoder.softwareConfigSupported) {
    defaultRung = 2
    notes.push('rung 2: only software VideoEncoder config supported in the page')
  } else {
    notes.push('rungs 1 and 2 unavailable: no WebCodecs VideoEncoder for H.264 in the page')
  }
  notes.push(
    nvenc.available
      ? `rung 3: ffmpeg h264_nvenc works (${nvenc.testEncodeMs} ms for 1 s of 720p30)`
      : `rung 3: h264_nvenc unavailable (${nvenc.error}), libx264 will be used`,
  )

  return {
    takenAt: new Date().toISOString(),
    platform: `${process.platform} ${process.arch}, node ${process.version}`,
    browser: {
      mode: session.mode,
      chromeVersion: session.chromeVersion,
      webglRenderer: session.webglRenderer,
      softwareWebgl: /swiftshader|software|llvmpipe/i.test(session.webglRenderer),
    },
    page,
    ffmpeg: { path: ff.path, source: ff.source, version: ffmpegVersion(ff.path), nvenc },
    defaultRung,
    rungNotes: notes,
  }
}

/** Writes `probe.json` into `dir` (created if needed) and returns its path. */
export function writeProbe(result: HostProbeResult, dir: string): string {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'probe.json')
  writeFileSync(file, JSON.stringify(result, null, 2) + '\n')
  return file
}
