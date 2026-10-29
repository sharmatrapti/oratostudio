import type { AddressInfo } from 'node:net'
import { WebSocketServer, type RawData, type WebSocket } from 'ws'
import type { HostMessage, PageMessage } from '../pageApi.js'

// The page's WebSocket sink: text frames carry HostMessage JSON, and `chunk` / `frame`
// messages are each followed by one binary frame. Handlers run in order, one at a time.

type ChunkMsg = Extract<HostMessage, { type: 'chunk' }>
type FrameMsg = Extract<HostMessage, { type: 'frame' }>
type StartMsg = Extract<HostMessage, { type: 'start' }>
type EndMsg = Extract<HostMessage, { type: 'end' }>

export interface SinkHandlers {
  onStart?(msg: StartMsg): void | Promise<void>
  onChunk?(msg: ChunkMsg, bytes: Uint8Array): void | Promise<void>
  onFrame?(msg: FrameMsg, bytes: Uint8Array): void | Promise<void>
  onEnd?(msg: EndMsg): void | Promise<void>
}

export interface Sink {
  url: string
  /** Resolves with the page's `end` message once every earlier handler has finished. */
  done: Promise<EndMsg>
  close(): Promise<void>
}

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data))
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

export async function startSink(handlers: SinkHandlers): Promise<Sink> {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0, maxPayload: 256 * 1024 * 1024 })
  await new Promise<void>((ok, fail) => {
    wss.once('listening', ok)
    wss.once('error', fail)
  })
  const port = (wss.address() as AddressInfo).port

  let resolveDone!: (m: EndMsg) => void
  let rejectDone!: (e: Error) => void
  const done = new Promise<EndMsg>((ok, fail) => {
    resolveDone = ok
    rejectDone = fail
  })

  wss.on('connection', (ws: WebSocket) => {
    let pending: ChunkMsg | FrameMsg | null = null
    let chain: Promise<void> = Promise.resolve()
    const enqueue = (fn: () => void | Promise<void>) => {
      chain = chain.then(fn).catch((e: unknown) => {
        rejectDone(e instanceof Error ? e : new Error(String(e)))
        ws.close(1011, 'handler failed')
      })
    }

    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (!isBinary) {
        const msg = JSON.parse(data.toString()) as HostMessage
        switch (msg.type) {
          case 'start':
            enqueue(() => handlers.onStart?.(msg))
            break
          case 'chunk':
          case 'frame':
            pending = msg
            break
          case 'end':
            enqueue(async () => {
              await handlers.onEnd?.(msg)
              resolveDone(msg)
            })
            break
        }
        return
      }
      const meta = pending
      pending = null
      if (!meta) {
        rejectDone(new Error('binary frame without a preceding chunk/frame message'))
        return
      }
      const bytes = toBytes(data)
      if (meta.type === 'chunk') {
        enqueue(() => handlers.onChunk?.(meta, bytes))
      } else {
        enqueue(async () => {
          await handlers.onFrame?.(meta, bytes)
          const ack: PageMessage = { type: 'ack', index: meta.index }
          if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(ack))
        })
      }
    })
    ws.on('error', (e) => rejectDone(e))
  })

  return {
    url: `ws://127.0.0.1:${port}`,
    done,
    close: () =>
      new Promise<void>((ok) => {
        for (const c of wss.clients) c.terminate()
        wss.close(() => ok())
      }),
  }
}
