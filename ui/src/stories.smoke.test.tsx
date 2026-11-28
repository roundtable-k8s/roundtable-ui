import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { composeStories, setProjectAnnotations } from '@storybook/react'
import type { Meta } from '@storybook/react'
import * as previewModule from '../.storybook/preview'

// Renders every story in the catalogue so one that throws (e.g. a missing
// router/provider) fails the suite; `storybook build` does not render stories.
// jsdom has no ResizeObserver (used by @xyflow/react)
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

setProjectAnnotations(previewModule.default as never)

const modules = import.meta.glob<Record<string, unknown>>('./**/*.stories.tsx', { eager: true })

describe('stories render', () => {
  afterEach(() => cleanup())

  for (const [file, mod] of Object.entries(modules)) {
    describe(file, () => {
      const composed = composeStories(mod as { default: Meta }) as Record<string, React.ComponentType>
      for (const [name, Story] of Object.entries(composed)) {
        it(name, () => {
          const errors: unknown[][] = []
          const spy = vi.spyOn(console, 'error').mockImplementation((...a) => {
            errors.push(a)
          })
          try {
            expect(() => render(<Story />)).not.toThrow()
          } finally {
            spy.mockRestore()
          }
          expect(errors.map((e) => e.map(String).join(' ').slice(0, 300))).toEqual([])
        })
      }
    })
  }
}, 60000)
