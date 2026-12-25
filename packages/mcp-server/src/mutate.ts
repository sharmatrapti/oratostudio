import {
  lintScene,
  uniqueIssues,
  type LayoutIssue,
  type ResolvedElement,
  type ResolvedScene,
  type Scene,
} from '@oratostudio/scene-schema'
import { assetFile, assetsDir } from '@oratostudio/render-host'
import type { Context } from './context.js'
import { snapshot } from './history.js'
import { writeScene, type OpenProject } from './project.js'

// The one way a tool changes the project (spec 07, section 6): resolve the new scene (so a
// bad timing reference or a placement cycle fails before anything is written), write
// scene.json atomically, snapshot it into history, and keep the open project in memory.

/**
 * A character with `lipsync` needs to know when its voice is heard: listen to the audio once
 * and keep the ranges in the asset's meta (spec 9.3), so resolving stays a pure function.
 */
async function hearVoices(ctx: Context, scene: Scene, projectDir: string): Promise<void> {
  const audio = new Map(
    [...scene.audio, ...scene.scenes.flatMap((s) => s.elements)].flatMap((e) =>
      e.type === 'audio' ? [[e.id, e.asset] as const] : [],
    ),
  )
  for (const el of scene.scenes.flatMap((s) => s.elements)) {
    if (el.type !== 'character2d' || !el.lipsync) continue
    const asset = scene.assets.find((a) => a.id === audio.get(el.lipsync!))
    if (asset && !asset.meta.speech) {
      asset.meta.speech = await ctx.host.speech(assetFile(asset.src, projectDir, assetsDir()))
    }
  }
}

export async function commit(
  ctx: Context,
  project: OpenProject,
  scene: Scene,
  entry: { tool: string; args: unknown; summary: string },
): Promise<{ resolved: ResolvedScene; history: number }> {
  await hearVoices(ctx, scene, project.dir)
  const resolved = await ctx.host.resolve(scene, project.dir)
  writeScene(project.dir, scene)
  project.scene = scene
  const history = snapshot(project.dir, scene, entry)
  return { resolved, history }
}

export function findResolved(r: ResolvedScene, id: string): ResolvedElement | undefined {
  return r.scenes.flatMap((s) => s.elements).find((e) => e.id === id)
}

/** The layout issues anywhere in the project that name `id`. */
export function issuesFor(r: ResolvedScene, id: string): LayoutIssue[] {
  return uniqueIssues(lintScene(r)).filter((i) =>
    i.kind === 'overlap' ? i.a === id || i.b === id : i.id === id,
  )
}

/** The summary of one drawn element after an edit: where it went and what is wrong with it. */
export function elementSummary(r: ResolvedScene, id: string) {
  const el = findResolved(r, id)
  if (!el) return { id }
  return {
    id,
    scene: el.sceneId,
    type: el.type,
    slot: el.slot,
    box: el.box,
    start: el.start,
    end: el.end,
    ...(el.text
      ? { text: { fontSize: el.text.fontSize, lines: el.text.lines, overflow: el.text.overflow } }
      : {}),
    // A character: where each action landed (WP 2.1 timeline), and how it is drawn (WP 2.2).
    ...(el.sprite
      ? {
          character: {
            asset: el.asset,
            actions: el.sprite.actions,
            mirror: el.mirror ?? false,
            tint: el.tint ?? null,
            // Under lipsync: when the mouth moves, in seconds of the element.
            ...(el.sprite.speech ? { speech: el.sprite.speech } : {}),
          },
        }
      : {}),
    issues: issuesFor(r, id),
  }
}
