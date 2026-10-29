import { describe, expect, it } from 'vitest'
import { packageName } from './version.js'

// Unit placeholder: the page itself runs in Chrome in test/page.browser.test.ts.
describe('renderer package', () => {
  it('exports its package name', () => {
    expect(packageName).toBe('@oratostudio/renderer')
  })
})
