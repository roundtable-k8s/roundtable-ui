import { describe, it, expect } from 'vitest'

// The component stories are split across two smoke test files by first
// character; every story file must be picked up by exactly one of them.
describe('component story smoke test split', () => {
  it('covers every story file exactly once', () => {
    const all = Object.keys(import.meta.glob('./*.stories.tsx'))
    const aK = Object.keys(import.meta.glob('./[A-Ka-k0-9]*.stories.tsx'))
    const rest = Object.keys(import.meta.glob('./[!A-Ka-k0-9]*.stories.tsx'))
    expect([...aK, ...rest].sort()).toEqual([...all].sort())
  })
})
