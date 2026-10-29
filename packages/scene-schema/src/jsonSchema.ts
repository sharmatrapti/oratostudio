import { zodToJsonSchema } from 'zod-to-json-schema'
import { Element, SceneSchema } from './scene.js'

/** JSON Schema for scene.json, for documentation and MCP tool inputs. */
export function sceneJsonSchema(): Record<string, unknown> {
  return zodToJsonSchema(SceneSchema, { name: 'Scene', $refStrategy: 'none' }) as Record<
    string,
    unknown
  >
}

/** JSON Schema for one element (the `element_add` payload shape). */
export function elementJsonSchema(): Record<string, unknown> {
  return zodToJsonSchema(Element, { name: 'Element', $refStrategy: 'none' }) as Record<
    string,
    unknown
  >
}
