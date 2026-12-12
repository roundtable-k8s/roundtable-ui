import { defineConfig, mergeConfig } from 'vitest/config'
import base from './vitest.config'

// Vitest config used only by StrykerJS (see stryker.config.json). It is the normal config minus
// coverage (Stryker does its own per-test coverage) and minus the story smoke tests, which render
// every story and would make each mutant slow.
export default mergeConfig(
  base,
  defineConfig({
    test: {
      coverage: { enabled: false, thresholds: {} },
      exclude: ['**/node_modules/**', '**/stories.smoke*.test.{ts,tsx}', 'src/test/storyCoverage.test.ts', 'src/test/storyRules.test.tsx'],
    },
  }),
)
