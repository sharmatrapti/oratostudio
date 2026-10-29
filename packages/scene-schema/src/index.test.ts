import { describe, expect, it } from 'vitest'
import { packageName } from './index.js'

describe('scene-schema placeholder', () => {
  it('exports its package name', () => {
    expect(packageName).toBe('@oratostudio/scene-schema')
  })
})
