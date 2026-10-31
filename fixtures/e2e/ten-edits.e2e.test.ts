// WP 1.8, Milestone 1 acceptance: the ten edits of PRD section 7, each one tool call with no
// pixel numbers, run through the MCP server on the M1 acceptance start scene (title, subtitle,
// logo, a colour background, one voice track). After every edit `layout_report` over the whole
// video shows zero issues. "Undo the last change" restores the snapshot before edit 10 byte for
// byte. The final 9:16 video is rendered as a draft, and a contact sheet of every stage is kept
// for the manual run. Timings go to fixtures/out/ten-edits/ten-edits.json.
import { execSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findFfprobe, probeMedia } from '@oratostudio/render-host'
import { RenderHost } from '../../packages/mcp-server/src/index.js'
import {
  connect,
  fixtures,
  repoRoot,
  type Harness,
} from '../../packages/mcp-server/test/harness.js'

const outDir = join(fixtures, 'out', 'ten-edits')
const projectDir = join(outDir, 'project')
let h: Harness

/** Each PRD line and the one call it resolves to (the tool descriptions' own examples). */
export const TEN_EDITS: { says: string; tool: string; args: Record<string, unknown> }[] = [
  { says: 'Make the title bigger.', tool: 'element_edit', args: { id: 'title', size: 'larger' } },
  {
    says: 'Put the logo in the top right corner.',
    tool: 'element_edit',
    args: { id: 'logo', moveTo: 'corner-tr' },
  },
  {
    says: 'Move the subtitle under the title with a small gap.',
    tool: 'element_edit',
    args: { id: 'subtitle', stack: { under: 'title', gap: 'small' } },
  },
  {
    says: 'Make the title come in word by word from the top.',
    tool: 'element_edit',
    args: {
      id: 'title',
      patch: {
        animations: [{ type: 'in', preset: 'slide-top', split: { by: 'word', stagger: 0.08 } }],
      },
    },
  },
  {
    says: 'Start the subtitle half a second after the title.',
    tool: 'element_edit',
    args: { id: 'subtitle', patch: { timeline: { start: 'with title +0.5' } } },
  },
  {
    says: 'Change the background to dark navy.',
    tool: 'project_settings',
    args: { background: 'bg' },
  },
  { says: 'Make the logo smaller.', tool: 'element_edit', args: { id: 'logo', size: 'smaller' } },
  {
    says: 'Use the brand colour for the title.',
    tool: 'element_edit',
    args: { id: 'title', patch: { color: 'brand' } },
  },
  {
    says: 'Add a lower-third with my name.',
    tool: 'element_add',
    args: {
      element: {
        id: 'name',
        type: 'text',
        text: 'Your Name',
        role: 'subtitle',
        placement: { slot: 'lower-third' },
      },
    },
  },
  { says: 'Make the whole video 9:16.', tool: 'project_settings', args: { aspect: '9:16' } },
]

const PIXEL_KEYS = new Set(['x', 'y', 'width', 'height', 'dx', 'dy', 'left', 'top', 'fontSize'])

/** Paths of any pixel values in a call's arguments: pixel keys, or a numeric size. */
function pixelValues(v: unknown, path = ''): string[] {
  if (Array.isArray(v)) return v.flatMap((x, i) => pixelValues(x, `${path}[${i}]`))
  if (v && typeof v === 'object') {
    return Object.entries(v).flatMap(([k, x]) => {
      const p = path ? `${path}.${k}` : k
      if (PIXEL_KEYS.has(k) || (k === 'size' && typeof x === 'number')) return [p]
      return pixelValues(x, p)
    })
  }
  return []
}

async function call(tool: string, args: Record<string, unknown>) {
  const r = await h.call(tool, args)
  expect(r.ok, `${tool} ${JSON.stringify(args)} -> ${r.text}`).toBe(true)
  return r
}

beforeAll(async () => {
  execSync('pnpm --filter @oratostudio/renderer build', { cwd: repoRoot, stdio: 'ignore' })
  rmSync(outDir, { recursive: true, force: true })
  for (const sub of ['media', 'renders', 'history']) {
    mkdirSync(join(projectDir, sub), { recursive: true })
  }
  copyFileSync(join(fixtures, 'scenes', 'm1-acceptance-start.json'), join(projectDir, 'scene.json'))
  for (const f of ['logo.png', 'voice.wav']) {
    copyFileSync(join(fixtures, 'media', f), join(projectDir, 'media', f))
  }
  h = await connect(new RenderHost())
  await call('project_open', { path: projectDir })
})

afterAll(async () => {
  await h?.close()
})

describe('Milestone 1: the ten edits', () => {
  it('each edit is one call with no pixel numbers and leaves zero layout issues', async () => {
    const steps: Record<string, unknown>[] = []
    const report = async (label: string) => {
      const r = await call('layout_report', {})
      const { issues } = r.json as { issues: unknown[] }
      expect(issues, `layout_report after ${label}`).toEqual([])
    }
    await report('opening')
    const sheet = async (name: string) => {
      const r = await call('render_contact_sheet', { count: 4, width: 240 })
      writeFileSync(join(outDir, `${name}.png`), Buffer.from(r.images[0]!.data, 'base64'))
    }
    await sheet('00-start')
    for (const [i, e] of TEN_EDITS.entries()) {
      expect(pixelValues(e.args), e.says).toEqual([])
      const t0 = performance.now()
      await call(e.tool, e.args)
      const editMs = Math.round(performance.now() - t0)
      const t1 = performance.now()
      await report(`edit ${i + 1} (${e.says})`)
      const reportMs = Math.round(performance.now() - t1)
      steps.push({ edit: i + 1, says: e.says, tool: e.tool, args: e.args, editMs, reportMs })
      await sheet(`${String(i + 1).padStart(2, '0')}`)
      if (i === TEN_EDITS.length - 2) {
        writeFileSync(
          join(outDir, 'before-edit-10.json'),
          readFileSync(join(projectDir, 'scene.json')),
        )
      }
    }
    writeFileSync(join(outDir, 'ten-edits.json'), JSON.stringify(steps, null, 2) + '\n')
    console.log(steps.map((s) => `${s.edit}. ${s.editMs} ms + report ${s.reportMs} ms`).join('\n'))
  })

  it('"Undo the last change" restores the snapshot before edit 10', async () => {
    const r = await call('history', { action: 'undo' })
    expect(r.ok).toBe(true)
    expect(readFileSync(join(projectDir, 'scene.json'), 'utf8')).toBe(
      readFileSync(join(outDir, 'before-edit-10.json'), 'utf8'),
    )
    // Back to 9:16 for the render.
    await call('history', { action: 'redo' })
  })

  it('the edited 9:16 video renders', async () => {
    const r = await call('render_video', { quality: 'draft' })
    const info = probeMedia(findFfprobe().path, String((r.json as { path: string }).path))
    expect(info.video).toMatchObject({ codec: 'h264', width: 480, height: 854 })
    expect(info.audioStreams).toBe(1)
    const frame = await call('render_frame', { t: 2, overlay: true })
    writeFileSync(
      join(outDir, 'final-9x16-overlay.png'),
      Buffer.from(frame.images[0]!.data, 'base64'),
    )
  })
})
