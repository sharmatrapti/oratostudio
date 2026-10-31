import { defineConfig } from 'vitest/config'

// Three test projects, selected by file pattern (spec 07, section 2):
//   unit     *.test.ts            no browser, no ffmpeg; `pnpm test`
//   browser  *.browser.test.ts    needs Chrome;          `pnpm test:browser`
//   e2e      *.e2e.test.ts        needs Chrome + ffmpeg; `pnpm test:e2e`
// Browser and e2e files run one at a time: one Chrome and one ffmpeg on a 7 GB laptop.

const common = {
  exclude: ['**/node_modules/**', '**/dist/**', 'docs/**', 'fixtures/out/**'],
}

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          ...common,
          name: 'unit',
          include: [
            'packages/*/src/**/*.test.ts',
            'packages/*/test/**/*.test.ts',
            'scripts/**/*.test.ts',
          ],
          exclude: [...common.exclude, '**/*.browser.test.ts', '**/*.e2e.test.ts'],
        },
      },
      {
        test: {
          ...common,
          name: 'browser',
          include: ['packages/*/src/**/*.browser.test.ts', 'packages/*/test/**/*.browser.test.ts'],
          fileParallelism: false,
          testTimeout: 60_000,
        },
      },
      {
        test: {
          ...common,
          name: 'e2e',
          include: ['packages/*/test/**/*.e2e.test.ts', 'fixtures/e2e/**/*.e2e.test.ts'],
          fileParallelism: false,
          testTimeout: 300_000,
        },
      },
    ],
  },
})
