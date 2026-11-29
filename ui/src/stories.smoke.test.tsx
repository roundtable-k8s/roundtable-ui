import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { composeStories, setProjectAnnotations } from '@storybook/react'
import type { Meta } from '@storybook/react'
import * as previewModule from '../.storybook/preview'

// Renders every story in the catalogue so one that throws (e.g. a missing
// router/provider) fails the suite; `storybook build` does not render stories.
// A story with a `play` function then has it run against the rendered canvas,
// so a broken interaction fails the test named after the story.
// jsdom has no ResizeObserver (used by @xyflow/react)
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

type ComposedStory = React.ComponentType & {
  play?: (context: { canvasElement: HTMLElement }) => Promise<void>
}

setProjectAnnotations(previewModule.default as never)

const modules = import.meta.glob<Record<string, unknown>>('./**/*.stories.tsx', { eager: true })

describe('stories render', () => {
  afterEach(() => cleanup())

  for (const [file, mod] of Object.entries(modules)) {
    describe(file, () => {
      const composed = composeStories(mod as { default: Meta }) as Record<string, ComposedStory>
      for (const [name, Story] of Object.entries(composed)) {
        it(name, async () => {
          const errors: unknown[][] = []
          const spy = vi.spyOn(console, 'error').mockImplementation((...a) => {
            errors.push(a)
          })
          try {
            let container!: HTMLElement
            expect(() => ({ container } = render(<Story />))).not.toThrow()
            if (Story.play) {
              // Plays drive the DOM like a user in a browser, outside act(), so
              // React must not expect act() here (it would log a warning).
              const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
              const actEnv = g.IS_REACT_ACT_ENVIRONMENT
              g.IS_REACT_ACT_ENVIRONMENT = false
              try {
                await Story.play({ canvasElement: container })
              } catch (e) {
                throw new Error(`play function of story "${file} > ${name}" failed: ${e instanceof Error ? e.message : String(e)}`, { cause: e })
              } finally {
                g.IS_REACT_ACT_ENVIRONMENT = actEnv
              }
            }
          } finally {
            spy.mockRestore()
          }
          expect(errors.map((e) => e.map(String).join(' ').slice(0, 300))).toEqual([])
        })
      }
    })
  }
}, 60000)
