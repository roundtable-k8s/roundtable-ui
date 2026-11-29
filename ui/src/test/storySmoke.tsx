import { describe, it, expect, vi, afterEach, afterAll } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { composeStories, setProjectAnnotations } from '@storybook/react'
import type { Meta } from '@storybook/react'
import * as previewModule from '../../.storybook/preview'
import { checkStory, parseOptOut } from './storyRules'
import { takeUnstubbedRequests } from './storyFetch'

// Renders every story it is given and checks the rules in ./storyRules.ts
// against it, so a story that throws, logs a React warning or breaks an
// accessibility rule fails the suite; `storybook build` does not render
// stories. The *.stories smoke tests are split by directory so vitest runs
// them in parallel (axe is slow in jsdom).

// jsdom has no ResizeObserver (used by @xyflow/react)
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

setProjectAnnotations(previewModule.default as never)

type Composed = React.ComponentType & {
  parameters?: { rules?: unknown }
  play?: (context: { canvasElement: HTMLElement }) => Promise<void>
}

// A play function drives the DOM like a user in a browser, outside act(), so
// React must not expect act() while it runs (it would log a warning).
async function runPlay(story: string, play: NonNullable<Composed['play']>, canvasElement: HTMLElement) {
  const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  const actEnv = g.IS_REACT_ACT_ENVIRONMENT
  const errors: string[] = []
  const errSpy = vi.spyOn(console, 'error').mockImplementation((...a) => {
    errors.push(a.map(String).join(' ').slice(0, 300))
  })
  g.IS_REACT_ACT_ENVIRONMENT = false
  try {
    await play({ canvasElement })
  } catch (e) {
    throw new Error(`play function of story "${story}" failed: ${e instanceof Error ? e.message : String(e)}`, { cause: e })
  } finally {
    g.IS_REACT_ACT_ENVIRONMENT = actEnv
    errSpy.mockRestore()
  }
  expect(errors, `"${story}" logged errors during play`).toEqual([])
}

export function describeStories(title: string, modules: Record<string, Record<string, unknown>>) {
  const optOuts: string[] = []

  describe(title, () => {
    afterEach(() => cleanup())
    afterAll(() => {
      if (optOuts.length) console.info(`Story rule opt-outs (${optOuts.length}):\n${optOuts.join('\n')}`)
    })

    if (Object.keys(modules).length === 0) it.skip('no stories', () => {})

    for (const [file, mod] of Object.entries(modules)) {
      describe(file, () => {
        const composed = composeStories(mod as { default: Meta }) as Record<string, Composed>
        for (const [name, Story] of Object.entries(composed)) {
          const story = `${file} > ${name}`
          const optOut = parseOptOut(Story.parameters?.rules)
          if (optOut.skip.length) optOuts.push(`  ${story}: skip ${optOut.skip.join(', ')} (${optOut.reason})`)
          it(name, async () => {
            expect(optOut.error, `"${story}": ${optOut.error}`).toBeUndefined()
            takeUnstubbedRequests()
            const consoleMessages: string[] = []
            const capture = (...a: unknown[]) => {
              consoleMessages.push(a.map(String).join(' '))
            }
            const errSpy = vi.spyOn(console, 'error').mockImplementation(capture)
            const warnSpy = vi.spyOn(console, 'warn').mockImplementation(capture)
            let container!: HTMLElement
            try {
              expect(() => ({ container } = render(<Story />))).not.toThrow()
            } finally {
              errSpy.mockRestore()
              warnSpy.mockRestore()
            }
            const failures = await checkStory(story, { root: document.body, consoleMessages, unstubbedRequests: takeUnstubbedRequests }, optOut.skip)
            expect(failures.join('\n')).toBe('')
            // The interaction check runs after the rules, which see the first render.
            if (Story.play) await runPlay(story, Story.play, container)
          })
        }
      })
    }
  }, 60000)
}
