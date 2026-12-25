import { demuxWebm, type WebmVideo } from './webm.js'
import { loadVideoElement, seekVideo } from './video.js'

// Where a character's pictures come from (spec 07, section 7; WP 2.11). A render asks for
// frames in order, so the file is read once and decoded forward with WebCodecs: the next frame
// costs a decode, not a seek. VP9 with alpha is two VP9 streams, colour and transparency; each
// has its own decoder and the two are joined into one I420A picture, which the canvas then
// draws as it draws a <video>. Anything this path cannot do (no WebCodecs, another container or
// codec, a decode error) falls back to seeking a <video>, frame for frame the same picture.

export interface PictureSource {
  readonly kind: 'decode' | 'seek'
  readonly width: number
  readonly height: number
  /** The picture shown at `time` seconds. Valid until the next call. */
  at(time: number): Promise<CanvasImageSource>
  dispose(): void
}

/** Chunks fed past the wanted one, so decoding runs while the page draws. */
const AHEAD = 6
/** How long to wait for one frame before the fallback takes over. */
const DECODE_TIMEOUT_MS = 10_000

export interface StreamChunk {
  data: Uint8Array
  key: boolean
}

/** Whether a VP9 frame of profile 0 to 2 is a keyframe, from its uncompressed header. */
export function isVp9Key(data: Uint8Array): boolean {
  const b = data[0] ?? 0
  const showExisting = (b & 0x08) !== 0
  return !showExisting && (b & 0x04) === 0
}

/**
 * The colour matrix a <video> uses for a stream that names none: Rec. 601 under 720 lines, else
 * Rec. 709. The decoder reports 709 for every size, which would shift a small file's colours.
 * Null when the keyframe names its own; then the decoder's report is right.
 */
export function guessedMatrix(keyframe: Uint8Array, height: number): 'smpte170m' | 'bt709' | null {
  // Profile 0 keyframe: one byte of flags, a 3-byte sync code, then color_space in 3 bits.
  const named = (keyframe[4] ?? 0) >> 5 !== 0
  return named ? null : height < 720 ? 'smpte170m' : 'bt709'
}

/** The last frame that starts at or before `ms`; the first frame for earlier times. */
export function frameIndexAt(timesMs: readonly number[], ms: number): number {
  let lo = 0
  let hi = timesMs.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (timesMs[mid]! <= ms + 1e-3) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Where to start feeding to reach `target`: on from `next`, or again from a keyframe. */
export function feedStart(
  keys: readonly boolean[],
  next: number,
  target: number,
  lastTaken: number,
): { from: number; restart: boolean } {
  let key = target
  while (key > 0 && !keys[key]) key--
  // Going on is right when the target is still to come and no keyframe lies between.
  if (next >= 0 && target > lastTaken && key <= next) return { from: next, restart: false }
  return { from: key, restart: true }
}

/** One VP9 stream decoded forward; `take(i)` gives frame i. */
class StreamDecoder {
  private decoder: VideoDecoder | null = null
  private readonly out = new Map<number, VideoFrame>()
  private readonly keys: boolean[]
  /** The next chunk to feed, or -1 when the decoder must start at a keyframe. */
  private next = -1
  private taken = -1
  private error: Error | null = null
  private wake: (() => void) | null = null

  constructor(
    private readonly config: VideoDecoderConfig,
    private readonly chunks: readonly StreamChunk[],
  ) {
    this.keys = chunks.map((c) => c.key)
  }

  async take(index: number): Promise<VideoFrame> {
    const { from, restart } = feedStart(this.keys, this.next, index, this.taken)
    if (restart) this.restart(from)
    this.feed(Math.min(index + AHEAD, this.chunks.length - 1))
    const deadline = performance.now() + DECODE_TIMEOUT_MS
    // The end of the file has no chunks after it to push the last frames out.
    let flushed: Promise<void> | null = null
    if (this.next >= this.chunks.length) {
      flushed = this.decoder!.flush().catch(() => undefined)
      this.next = -1
    }
    while (!this.out.has(index)) {
      if (this.error) throw this.error
      if (performance.now() > deadline) throw new Error(`frame ${index} was not decoded in time`)
      await this.output(deadline - performance.now())
    }
    if (flushed) await flushed
    if (this.error) throw this.error
    const frame = this.out.get(index)!
    this.out.delete(index)
    for (const [i, f] of this.out) {
      if (i < index) {
        f.close()
        this.out.delete(i)
      }
    }
    this.taken = index
    return frame
  }

  private restart(from: number): void {
    this.drop()
    this.taken = from - 1
    this.next = from
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.reset()
    else {
      this.decoder = new VideoDecoder({
        output: (f) => {
          this.out.set(Math.round(f.timestamp / 1000), f)
          this.wake?.()
        },
        error: (e) => {
          this.error = e instanceof Error ? e : new Error(String(e))
          this.wake?.()
        },
      })
    }
    this.decoder.configure(this.config)
  }

  private feed(to: number): void {
    for (; this.next <= to; this.next++) {
      const c = this.chunks[this.next]!
      // The timestamp carries the frame's number, in thousandths of a "second".
      this.decoder!.decode(
        new EncodedVideoChunk({
          type: c.key ? 'key' : 'delta',
          timestamp: this.next * 1000,
          data: c.data,
        }),
      )
    }
  }

  /** Resolves at the next decoded frame, at an error, or after `ms`. */
  private output(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        this.wake = null
        resolve()
      }
      const timer = setTimeout(done, Math.max(1, ms))
      this.wake = done
    })
  }

  private drop(): void {
    for (const f of this.out.values()) f.close()
    this.out.clear()
  }

  dispose(): void {
    this.drop()
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close()
    this.decoder = null
    this.next = -1
  }
}

class DecodeSource implements PictureSource {
  readonly kind = 'decode'
  private readonly colour: StreamDecoder
  private readonly alpha: StreamDecoder
  private readonly times: number[]
  private readonly matrix: 'smpte170m' | 'bt709' | null
  private readonly planes: ArrayBuffer
  private readonly scratch: ArrayBuffer
  private shown: VideoFrame | null = null
  private shownIndex = -1
  /** The frame after the one shown, made while the page draws. */
  private ahead: { index: number; frame: Promise<VideoFrame> } | null = null
  private disposed = false

  constructor(
    video: WebmVideo,
    config: VideoDecoderConfig,
    readonly width = video.width,
    readonly height = video.height,
  ) {
    this.times = video.frames.map((f) => f.timeMs)
    this.matrix = guessedMatrix(video.frames[0]!.data, height)
    this.colour = new StreamDecoder(config, video.frames)
    this.alpha = new StreamDecoder(
      config,
      video.frames.map((f) => ({ data: f.alpha!, key: isVp9Key(f.alpha!) })),
    )
    const y = width * height
    const uv = Math.ceil(width / 2) * Math.ceil(height / 2)
    this.planes = new ArrayBuffer(2 * y + 2 * uv)
    this.scratch = new ArrayBuffer(2 * uv)
  }

  async at(time: number): Promise<CanvasImageSource> {
    const index = frameIndexAt(this.times, time * 1000)
    if (this.shown && this.shownIndex === index) return this.shown
    const ahead = this.ahead
    this.ahead = null
    let frame: VideoFrame
    if (ahead?.index === index) frame = await ahead.frame
    else {
      // The decoders and the buffer serve one frame at a time: let the unwanted one finish.
      if (ahead) (await ahead.frame).close()
      frame = await this.make(index)
    }
    this.shown?.close()
    this.shown = frame
    this.shownIndex = index
    if (index + 1 < this.times.length && !this.disposed) {
      const next = this.make(index + 1)
      // An error is raised by the call that wants the frame, not here.
      next.catch(() => undefined)
      this.ahead = { index: index + 1, frame: next }
    }
    return frame
  }

  private async make(index: number): Promise<VideoFrame> {
    const [c, a] = await Promise.all([this.colour.take(index), this.alpha.take(index)])
    try {
      return await this.join(c, a)
    } finally {
      c.close()
      a.close()
    }
  }

  /** The colour frame's three planes, then the alpha frame's luma as the fourth. */
  private async join(colour: VideoFrame, alpha: VideoFrame): Promise<VideoFrame> {
    if (colour.format !== 'I420' || alpha.format !== 'I420') {
      throw new Error(`decoded as ${colour.format} and ${alpha.format}, expected I420`)
    }
    const { width: w, height: h } = this
    const cw = Math.ceil(w / 2)
    const uv = cw * Math.ceil(h / 2)
    const rect = { x: 0, y: 0, width: w, height: h }
    const layout = [
      { offset: 0, stride: w },
      { offset: w * h, stride: cw },
      { offset: w * h + uv, stride: cw },
    ]
    const aAt = w * h + 2 * uv
    await colour.copyTo(this.planes, { rect, layout })
    // copyTo writes every plane: the alpha stream's empty chroma would land after its luma, past
    // the buffer, so it goes over the colour's first and the colour's is put back.
    const chroma = new Uint8Array(this.planes, w * h, 2 * uv)
    const keep = new Uint8Array(this.scratch)
    keep.set(chroma)
    await alpha.copyTo(this.planes, {
      rect,
      layout: [{ offset: aAt, stride: w }, layout[1]!, layout[2]!],
    })
    chroma.set(keep)
    return new VideoFrame(this.planes, {
      format: 'I420A',
      codedWidth: w,
      codedHeight: h,
      timestamp: colour.timestamp,
      layout: [...layout, { offset: aAt, stride: w }],
      colorSpace: {
        ...colour.colorSpace.toJSON(),
        ...(this.matrix ? { matrix: this.matrix } : {}),
      },
    } as VideoFrameBufferInit)
  }

  dispose(): void {
    this.disposed = true
    this.ahead?.frame.then(
      (f) => f.close(),
      () => undefined,
    )
    this.ahead = null
    this.shown?.close()
    this.shown = null
    this.colour.dispose()
    this.alpha.dispose()
  }
}

async function seekSource(url: string): Promise<PictureSource> {
  const v = await loadVideoElement(url)
  return {
    kind: 'seek',
    width: v.videoWidth,
    height: v.videoHeight,
    async at(time) {
      await seekVideo(v, time)
      return v
    },
    dispose() {
      v.removeAttribute('src')
      v.load()
    },
  }
}

/** A decoder for the file, or null when this path does not cover it. */
async function decodeSource(url: string): Promise<PictureSource | null> {
  if (typeof VideoDecoder === 'undefined') return null
  const res = await fetch(url)
  if (!res.ok) return null
  let video: WebmVideo
  try {
    video = demuxWebm(new Uint8Array(await res.arrayBuffer()))
  } catch {
    return null
  }
  const vp9 = video.codec?.startsWith('vp09.00') === true
  if (!vp9 || video.frames.length === 0 || !video.frames.every((f) => f.alpha)) return null
  const config: VideoDecoderConfig = {
    codec: video.codec!,
    codedWidth: video.width,
    codedHeight: video.height,
    // Software was the quicker of the two on the dev laptop, and gives I420 (docs/04, 2026-12-25).
    hardwareAcceleration: 'prefer-software',
  }
  if (!(await VideoDecoder.isConfigSupported(config)).supported) return null
  return new DecodeSource(video, config)
}

/** `globalThis.__oratoFrames = 'seek'` before `load` forces the <video> path, to compare the two. */
function seekForced(): boolean {
  return (globalThis as { __oratoFrames?: string }).__oratoFrames === 'seek'
}

export async function openPictures(url: string): Promise<PictureSource> {
  const decoded = seekForced() ? null : await decodeSource(url)
  if (!decoded) return seekSource(url)
  let current = decoded
  return {
    get kind() {
      return current.kind
    },
    width: decoded.width,
    height: decoded.height,
    async at(time) {
      try {
        return await current.at(time)
      } catch (e) {
        if (current.kind === 'seek') throw e
        console.warn(`decoding ${url} failed, seeking instead: ${String(e)}`)
        current.dispose()
        current = await seekSource(url)
        return current.at(time)
      }
    },
    dispose: () => current.dispose(),
  }
}
