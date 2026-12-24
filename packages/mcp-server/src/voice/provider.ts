// The voice provider interface (spec 9.3). A provider turns text into a WAV file; everything
// else (ids, reuse, the asset, the error form) is voice_generate's, so switching the provider
// changes nothing in scene.json but the asset's file.

export interface Voice {
  /** The word a user says: `ava`, `neerja-expressive`. */
  name: string
  /** The provider's own id: `en-US-AvaNeural`. */
  id: string
  locale: string
  gender: string
  style: string
}

export interface VoiceRequest {
  text: string
  /** The provider's voice id. */
  voice: string
  /** 1 is the voice's normal speed. */
  speed: number
}

export interface VoiceProvider {
  name: string
  /** True when the audio is for drafts only, because its publishing rights are not settled. */
  draftOnly: boolean
  voices: Voice[]
  /** Write a mono 48 kHz 16-bit WAV to `file`, or throw with a message fit for the user. */
  synthesize(request: VoiceRequest, file: string): Promise<void>
}
