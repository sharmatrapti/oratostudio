import type { HostMessage, PageMessage } from './api.js'

const WS_HIGH_WATER = 64 * 1024 * 1024

/** The page side of the host's WebSocket sink: JSON messages, binary payloads, back-pressure. */
export class Sink {
  private ws: WebSocket
  private opened: Promise<void>
  /** Raw frames sent minus frames the host has acknowledged. */
  private outstanding = 0

  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.binaryType = 'arraybuffer'
    this.opened = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true })
      this.ws.addEventListener('error', () => reject(new Error(`WebSocket error on ${url}`)), {
        once: true,
      })
    })
    this.ws.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string') return
      const m = JSON.parse(ev.data) as PageMessage
      if (m.type === 'ack') this.outstanding--
    })
  }

  ready(): Promise<void> {
    return this.opened
  }

  /** Count one unacknowledged frame, then wait until at most `max` are in flight. */
  async sent(max: number): Promise<void> {
    this.outstanding++
    while (this.outstanding > max) await new Promise((r) => setTimeout(r, 1))
  }

  message(m: HostMessage): void {
    this.ws.send(JSON.stringify(m))
  }

  async binary(bytes: Uint8Array): Promise<void> {
    while (this.ws.bufferedAmount > WS_HIGH_WATER) await new Promise((r) => setTimeout(r, 2))
    this.ws.send(bytes)
  }

  async close(): Promise<void> {
    while (this.ws.bufferedAmount > 0) await new Promise((r) => setTimeout(r, 2))
    await new Promise<void>((resolve) => {
      this.ws.addEventListener('close', () => resolve(), { once: true })
      this.ws.close(1000, 'done')
    })
  }
}
