/** Seconds of sound in a PCM WAV file, read from its chunks; throws when it is not one. */
export function wavDuration(wav: Buffer): number {
  if (
    wav.length < 12 ||
    wav.toString('latin1', 0, 4) !== 'RIFF' ||
    wav.toString('latin1', 8, 12) !== 'WAVE'
  ) {
    throw new Error('not a WAV file')
  }
  let byteRate = 0
  for (let at = 12; at + 8 <= wav.length;) {
    const id = wav.toString('latin1', at, at + 4)
    const size = wav.readUInt32LE(at + 4)
    if (id === 'fmt ' && at + 20 <= wav.length) byteRate = wav.readUInt32LE(at + 16)
    if (id === 'data') {
      if (!byteRate) break
      return Math.min(size, wav.length - at - 8) / byteRate
    }
    at += 8 + size + (size % 2)
  }
  throw new Error('the WAV file has no sound data')
}
