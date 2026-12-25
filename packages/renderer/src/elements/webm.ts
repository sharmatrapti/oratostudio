// A Matroska (WebM) reader for the decoder path (spec 07, sections 7 and 9.1; WP 2.11). It
// walks the EBML tree of a whole file held in memory and returns the first video track's
// frames in file order: each one's bytes, its time, whether it is a keyframe, and the alpha
// plane's bytes when the block carries one (VP9 with alpha: a second VP9 stream in the block's
// BlockAdditional with id 1, as ffmpeg and CreateStudio both write it and as the browser's
// <video> composites it). WebCodecs' VideoDecoder sees only the colour stream, so the caller
// decodes the alpha bytes through a second decoder. Pure: no DOM, so it is unit-tested in Node
// on the packed files.

export interface WebmFrame {
  /** Position in the track, from 0. */
  index: number
  /** Presentation time in milliseconds from the track's start. */
  timeMs: number
  key: boolean
  /** The colour frame's bytes (a VP9 frame, or an AVC sample). */
  data: Uint8Array
  /** The alpha frame's bytes (BlockAdditional id 1), or null when the block has none. */
  alpha: Uint8Array | null
}

export interface WebmVideo {
  /** The Matroska codec id, e.g. `V_VP9`. */
  codecId: string
  /** The WebCodecs codec string, e.g. `vp09.00.10.08`, or null when the codec has none here. */
  codec: string | null
  /** The decoder description (AVC's avcC) when the codec needs one. */
  description: Uint8Array | null
  width: number
  height: number
  /** Nanoseconds per timecode unit (1,000,000 is the WebM default). */
  timecodeScale: number
  frames: WebmFrame[]
}

// Element ids, with their length marker bits, as the spec writes them.
const ID = {
  EBML: 0x1a45dfa3,
  Segment: 0x18538067,
  Info: 0x1549a966,
  TimecodeScale: 0x2ad7b1,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackNumber: 0xd7,
  TrackType: 0x83,
  CodecID: 0x86,
  CodecPrivate: 0x63a2,
  Video: 0xe0,
  PixelWidth: 0xb0,
  PixelHeight: 0xba,
  Cluster: 0x1f43b675,
  Timecode: 0xe7,
  SimpleBlock: 0xa3,
  BlockGroup: 0xa0,
  Block: 0xa1,
  ReferenceBlock: 0xfb,
  BlockAdditions: 0x75a1,
  BlockMore: 0xa6,
  BlockAddID: 0xee,
  BlockAdditional: 0xa5,
  Cues: 0x1c53bb6b,
} as const

const UNKNOWN_SIZE = -1

interface Header {
  id: number
  /** Byte length of the data, or UNKNOWN_SIZE. */
  size: number
  /** Where the data starts. */
  dataStart: number
}

export class WebmError extends Error {}

/** Read an EBML element header at `pos`. */
function readHeader(b: Uint8Array, pos: number): Header {
  if (pos >= b.length) throw new WebmError(`element header past the end at ${pos}`)
  // The id keeps its marker bits.
  const first = b[pos]!
  const idLen = first >= 0x80 ? 1 : first >= 0x40 ? 2 : first >= 0x20 ? 3 : first >= 0x10 ? 4 : 0
  if (idLen === 0) throw new WebmError(`bad element id at ${pos}`)
  let id = 0
  for (let i = 0; i < idLen; i++) id = id * 256 + b[pos + i]!
  const s = pos + idLen
  const sb = b[s]
  if (sb === undefined) throw new WebmError(`element size past the end at ${s}`)
  let sizeLen = 1
  let mask = 0x80
  while (sizeLen <= 8 && (sb & mask) === 0) {
    sizeLen++
    mask >>= 1
  }
  if (sizeLen > 8) throw new WebmError(`bad element size at ${s}`)
  let size = sb & (mask - 1)
  let allOnes = size === mask - 1
  for (let i = 1; i < sizeLen; i++) {
    const v = b[s + i]!
    if (v !== 0xff) allOnes = false
    size = size * 256 + v
  }
  return { id, size: allOnes ? UNKNOWN_SIZE : size, dataStart: s + sizeLen }
}

function readUint(b: Uint8Array, start: number, len: number): number {
  let v = 0
  for (let i = 0; i < len; i++) v = v * 256 + b[start + i]!
  return v
}

function readString(b: Uint8Array, start: number, len: number): string {
  let s = ''
  for (let i = 0; i < len; i++) {
    const c = b[start + i]!
    if (c === 0) break
    s += String.fromCharCode(c)
  }
  return s
}

/** A block's payload: track number, relative timecode, flags, then the frame bytes (no lacing). */
function readBlock(b: Uint8Array, start: number, end: number) {
  const first = b[start]!
  let len = 1
  let mask = 0x80
  while (len <= 8 && (first & mask) === 0) {
    len++
    mask >>= 1
  }
  let track = first & (mask - 1)
  for (let i = 1; i < len; i++) track = track * 256 + b[start + i]!
  const t = start + len
  const timecode = (((b[t]! << 8) | b[t + 1]!) << 16) >> 16
  const flags = b[t + 2]!
  if ((flags & 0x06) !== 0) throw new WebmError(`laced video block at ${start}: not supported`)
  return { track, timecode, flags, data: b.subarray(t + 3, end) }
}

/** The WebCodecs codec string for a track, from its codec id and private data. */
export function codecString(codecId: string, priv: Uint8Array | null): string | null {
  if (codecId === 'V_VP9') {
    // ffmpeg writes CodecPrivate as vpcC feature records: id, length, value.
    let profile = 0
    let level = 10
    let depth = 8
    if (priv) {
      let p = 0
      while (p + 2 <= priv.length) {
        const id = priv[p]!
        const len = priv[p + 1]!
        const v = readUint(priv, p + 2, len)
        if (id === 1) profile = v
        else if (id === 2) level = v
        else if (id === 3) depth = v
        p += 2 + len
      }
    }
    const two = (n: number) => String(n).padStart(2, '0')
    return `vp09.${two(profile)}.${two(level)}.${two(depth)}`
  }
  if (codecId === 'V_VP8') return 'vp8'
  if (codecId === 'V_MPEG4/ISO/AVC' && priv && priv.length >= 4) {
    const hex = (n: number) => n.toString(16).padStart(2, '0')
    return `avc1.${hex(priv[1]!)}${hex(priv[2]!)}${hex(priv[3]!)}`
  }
  return null
}

/**
 * Read the first video track of a WebM file. Throws WebmError on a file that is not Matroska
 * or has no video track.
 */
export function demuxWebm(bytes: Uint8Array): WebmVideo {
  const b = bytes
  const head = readHeader(b, 0)
  if (head.id !== ID.EBML) throw new WebmError('not an EBML (WebM) file')
  let pos = head.dataStart + head.size
  const seg = readHeader(b, pos)
  if (seg.id !== ID.Segment) throw new WebmError(`expected a Segment at ${pos}`)
  const segEnd = seg.size === UNKNOWN_SIZE ? b.length : Math.min(b.length, seg.dataStart + seg.size)

  let timecodeScale = 1_000_000
  let videoTrack = -1
  let codecId = ''
  let priv: Uint8Array | null = null
  let width = 0
  let height = 0
  const frames: WebmFrame[] = []

  const parseTrackEntry = (start: number, end: number) => {
    let number = -1
    let type = -1
    let id = ''
    let cp: Uint8Array | null = null
    let w = 0
    let h = 0
    let p = start
    while (p < end) {
      const e = readHeader(b, p)
      const dEnd = e.dataStart + e.size
      if (e.id === ID.TrackNumber) number = readUint(b, e.dataStart, e.size)
      else if (e.id === ID.TrackType) type = readUint(b, e.dataStart, e.size)
      else if (e.id === ID.CodecID) id = readString(b, e.dataStart, e.size)
      else if (e.id === ID.CodecPrivate) cp = b.subarray(e.dataStart, dEnd)
      else if (e.id === ID.Video) {
        let q = e.dataStart
        while (q < dEnd) {
          const v = readHeader(b, q)
          if (v.id === ID.PixelWidth) w = readUint(b, v.dataStart, v.size)
          else if (v.id === ID.PixelHeight) h = readUint(b, v.dataStart, v.size)
          q = v.dataStart + v.size
        }
      }
      p = dEnd
    }
    if (type === 1 && videoTrack < 0) {
      videoTrack = number
      codecId = id
      priv = cp
      width = w
      height = h
    }
  }

  const parseCluster = (start: number, end: number): number => {
    let clusterTime = 0
    let p = start
    while (p < end) {
      const e = readHeader(b, p)
      // An unknown-size cluster ends where the next cluster (or the cues) begins.
      if (e.id === ID.Cluster || e.id === ID.Cues) return p
      const dEnd = e.size === UNKNOWN_SIZE ? end : e.dataStart + e.size
      if (e.id === ID.Timecode) clusterTime = readUint(b, e.dataStart, e.size)
      else if (e.id === ID.SimpleBlock) {
        const blk = readBlock(b, e.dataStart, dEnd)
        if (blk.track === videoTrack) {
          frames.push({
            index: frames.length,
            timeMs: ((clusterTime + blk.timecode) * timecodeScale) / 1e6,
            key: (blk.flags & 0x80) !== 0,
            data: blk.data,
            alpha: null,
          })
        }
      } else if (e.id === ID.BlockGroup) {
        let blk: ReturnType<typeof readBlock> | null = null
        let alpha: Uint8Array | null = null
        let referenced = false
        let q = e.dataStart
        while (q < dEnd) {
          const g = readHeader(b, q)
          const gEnd = g.dataStart + g.size
          if (g.id === ID.Block) blk = readBlock(b, g.dataStart, gEnd)
          else if (g.id === ID.ReferenceBlock) referenced = true
          else if (g.id === ID.BlockAdditions) {
            let r = g.dataStart
            while (r < gEnd) {
              const m = readHeader(b, r)
              const mEnd = m.dataStart + m.size
              if (m.id === ID.BlockMore) {
                let addId = 1
                let add: Uint8Array | null = null
                let s = m.dataStart
                while (s < mEnd) {
                  const x = readHeader(b, s)
                  const xEnd = x.dataStart + x.size
                  if (x.id === ID.BlockAddID) addId = readUint(b, x.dataStart, x.size)
                  else if (x.id === ID.BlockAdditional) add = b.subarray(x.dataStart, xEnd)
                  s = xEnd
                }
                if (addId === 1 && add) alpha = add
              }
              r = mEnd
            }
          }
          q = gEnd
        }
        if (blk && blk.track === videoTrack) {
          frames.push({
            index: frames.length,
            timeMs: ((clusterTime + blk.timecode) * timecodeScale) / 1e6,
            key: !referenced,
            data: blk.data,
            alpha,
          })
        }
      }
      p = dEnd
    }
    return p
  }

  pos = seg.dataStart
  while (pos < segEnd) {
    const e = readHeader(b, pos)
    const dEnd = e.size === UNKNOWN_SIZE ? segEnd : Math.min(segEnd, e.dataStart + e.size)
    if (e.id === ID.Info) {
      let p = e.dataStart
      while (p < dEnd) {
        const x = readHeader(b, p)
        if (x.id === ID.TimecodeScale) timecodeScale = readUint(b, x.dataStart, x.size)
        p = x.dataStart + x.size
      }
    } else if (e.id === ID.Tracks) {
      let p = e.dataStart
      while (p < dEnd) {
        const x = readHeader(b, p)
        if (x.id === ID.TrackEntry) parseTrackEntry(x.dataStart, x.dataStart + x.size)
        p = x.dataStart + x.size
      }
    } else if (e.id === ID.Cluster) {
      if (videoTrack < 0) throw new WebmError('a Cluster before the Tracks: no video track found')
      const next = parseCluster(e.dataStart, dEnd)
      pos = e.size === UNKNOWN_SIZE ? next : dEnd
      continue
    }
    pos = dEnd
  }
  if (videoTrack < 0) throw new WebmError('no video track')
  return {
    codecId,
    codec: codecString(codecId, priv),
    description: codecId === 'V_MPEG4/ISO/AVC' ? priv : null,
    width,
    height,
    timecodeScale,
    frames,
  }
}

/** The index of the last keyframe at or before `index`. */
export function keyframeBefore(frames: readonly WebmFrame[], index: number): number {
  for (let i = Math.min(index, frames.length - 1); i >= 0; i--) if (frames[i]!.key) return i
  return 0
}
