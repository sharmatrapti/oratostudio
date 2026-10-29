import { randomBytes } from 'node:crypto'
import { createReadStream, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, resolve, sep } from 'node:path'

// Local HTTP server for the render page and its media (spec 07, 8.1 and 12):
// 127.0.0.1, random port, per-session token in the path, Range support for video seeking,
// one mount per folder so the page never sees the file system layout.

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

export interface AssetServer {
  /** `http://127.0.0.1:<port>/<token>` */
  baseUrl: string
  port: number
  token: string
  /** URL of a file inside a mount: `url('renderer', 'index.html')`. */
  url(mount: string, relPath: string): string
  /** Add or replace a mount while running. */
  mount(name: string, dir: string): void
  close(): Promise<void>
}

export async function startAssetServer(mounts: Record<string, string> = {}): Promise<AssetServer> {
  const token = randomBytes(12).toString('hex')
  const roots = new Map<string, string>()
  for (const [name, dir] of Object.entries(mounts)) roots.set(name, resolve(dir))

  const server: Server = createServer((req, res) => handle(req, res, token, roots))
  await new Promise<void>((ok, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => ok())
  })
  const port = (server.address() as AddressInfo).port
  const baseUrl = `http://127.0.0.1:${port}/${token}`

  return {
    baseUrl,
    port,
    token,
    url: (mount, relPath) => `${baseUrl}/${mount}/${relPath.split(sep).join('/')}`,
    mount: (name, dir) => {
      roots.set(name, resolve(dir))
    },
    close: () =>
      new Promise<void>((ok) => {
        server.closeAllConnections()
        server.close(() => ok())
      }),
  }
}

function handle(
  req: IncomingMessage,
  res: ServerResponse,
  token: string,
  roots: Map<string, string>,
): void {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const [tok, mount, ...rest] = parts
  const root = mount ? roots.get(mount) : undefined
  if (tok !== token || !root || rest.length === 0) {
    res.writeHead(404).end('not found')
    return
  }
  const file = resolve(root, join(...rest))
  if (file !== root && !file.startsWith(root + sep)) {
    res.writeHead(403).end('forbidden')
    return
  }
  let st
  try {
    st = statSync(file)
  } catch {
    res.writeHead(404).end('not found')
    return
  }
  if (!st.isFile()) {
    res.writeHead(404).end('not found')
    return
  }

  const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'
  const headers: Record<string, string | number> = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  }

  const range = req.headers.range
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (!m) {
      res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end()
      return
    }
    let start = m[1] ? Number(m[1]) : NaN
    let end = m[2] ? Number(m[2]) : NaN
    if (Number.isNaN(start)) {
      // suffix range: last N bytes
      start = Math.max(0, st.size - end)
      end = st.size - 1
    } else if (Number.isNaN(end) || end >= st.size) {
      end = st.size - 1
    }
    if (start > end || start >= st.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end()
      return
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`
    headers['Content-Length'] = end - start + 1
    res.writeHead(206, headers)
    if (req.method === 'HEAD') return void res.end()
    createReadStream(file, { start, end }).pipe(res)
    return
  }

  headers['Content-Length'] = st.size
  res.writeHead(200, headers)
  if (req.method === 'HEAD') return void res.end()
  createReadStream(file).pipe(res)
}
