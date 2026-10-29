import { describe, expect, it } from 'vitest'
import { packageName, serverName } from './index.js'

describe('mcp-server placeholder', () => {
  it('is named oratostudio (D10)', () => {
    expect(packageName).toBe('@oratostudio/mcp-server')
    expect(serverName).toBe('oratostudio')
  })
})
