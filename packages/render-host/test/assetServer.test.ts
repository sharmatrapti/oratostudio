import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startAssetServer, type AssetServer } from '../src/assetServer.js'

let dir: string
let server: AssetServer

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'orato-assets-'))
  writeFileSync(join(dir, 'clip.webm'), Buffer.from('0123456789abcdef'))
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>x</title>')
  server = await startAssetServer({ project: dir })
})

afterAll(async () => {
  await server.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('asset server', () => {
  it('serves a whole file with its MIME type', async () => {
    const r = await fetch(server.url('project', 'index.html'))
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toContain('text/html')
    expect(r.headers.get('accept-ranges')).toBe('bytes')
  })

  it('honours Range requests (video seeking needs them)', async () => {
    const r = await fetch(server.url('project', 'clip.webm'), { headers: { Range: 'bytes=4-7' } })
    expect(r.status).toBe(206)
    expect(r.headers.get('content-range')).toBe('bytes 4-7/16')
    expect(await r.text()).toBe('4567')

    const tail = await fetch(server.url('project', 'clip.webm'), {
      headers: { Range: 'bytes=12-' },
    })
    expect(tail.status).toBe(206)
    expect(await tail.text()).toBe('cdef')

    const bad = await fetch(server.url('project', 'clip.webm'), { headers: { Range: 'bytes=99-' } })
    expect(bad.status).toBe(416)
  })

  it('rejects a wrong token, an unknown mount and path traversal', async () => {
    const wrongToken = await fetch(`http://127.0.0.1:${server.port}/nope/project/index.html`)
    expect(wrongToken.status).toBe(404)
    const unknownMount = await fetch(`${server.baseUrl}/other/index.html`)
    expect(unknownMount.status).toBe(404)
    const traversal = await fetch(`${server.baseUrl}/project/..%2F..%2Fpackage.json`)
    expect([403, 404]).toContain(traversal.status)
  })
})
