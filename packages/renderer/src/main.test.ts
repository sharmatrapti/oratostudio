import { describe, expect, it } from 'vitest'
import { packageName } from './version.js'

// Unit placeholder: the page itself runs in Chrome in WP 0.3's *.browser.test.ts.
describe('renderer placeholder', () => {
  it('exports its package name', () => {
    expect(packageName).toBe('@oratostudio/renderer')
  })
})
