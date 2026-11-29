import { describe, it, expect, vi, afterEach, afterAll } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { composeStories, setProjectAnnotations } from '@storybook/react'
import type { Meta } from '@storybook/react'
import * as previewModule from '../.storybook/preview'
import { checkStory, parseOptOut } from './test/storyRules'

// Renders every story in the catalogue and checks the rules in
// src/test/storyRules.ts against it, so a story that throws, logs a React
// warning or breaks an accessibility rule fails the suite; `storybook build`
// does not render stories.
// jsdom has no ResizeObserver (used by @xyflow/react)
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

setProjectAnnotations(previewModule.default as never)

const modules = import.meta.glob<Record<string, unknown>>('./**/*.stories.tsx', { eager: true })

type Composed = React.ComponentType & { parameters?: { rules?: unknown } }

const optOuts: string[] = []

describe('stories render', () => {
  afterEach(() => cleanup())
  afterAll(() => {
    if (optOuts.length) console.info(`Story rule opt-outs (${optOuts.length}):\n${optOuts.join('\n')}`)
  })

  for (const [file, mod] of Object.entries(modules)) {
    describe(file, () => {
      const composed = composeStories(mod as { default: Meta }) as Record<string, Composed>
      for (const [name, Story] of Object.entries(composed)) {
        const story = `${file} > ${name}`
        const optOut = parseOptOut(Story.parameters?.rules)
        if (optOut.skip.length) optOuts.push(`  ${story}: skip ${optOut.skip.join(', ')} (${optOut.reason})`)
        it(name, async () => {
          expect(optOut.error, `"${story}": ${optOut.error}`).toBeUndefined()
          const consoleMessages: string[] = []
          const capture = (...a: unknown[]) => {
            consoleMessages.push(a.map(String).join(' '))
          }
          const errSpy = vi.spyOn(console, 'error').mockImplementation(capture)
          const warnSpy = vi.spyOn(console, 'warn').mockImplementation(capture)
          try {
            expect(() => render(<Story />)).not.toThrow()
          } finally {
            errSpy.mockRestore()
            warnSpy.mockRestore()
          }
          const failures = await checkStory(story, { root: document.body, consoleMessages }, optOut.skip)
          expect(failures).toEqual([])
        })
      }
    })
  }
}, 60000)
