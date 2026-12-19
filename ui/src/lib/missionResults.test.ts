import { describe, it, expect } from 'vitest'
import { resultChains } from './missionResults'

describe('resultChains (mutation survivors)', () => {
  it('shows a null output as no output, not as the text null', () => {
    expect(resultChains({ chains: { a: { output: null, steps: [{ name: 's', output: null, error: null }] } } })).toEqual([
      { name: 'a', output: undefined, steps: [{ name: 's', output: undefined, error: undefined }] },
    ])
  })

  it('reads no chains from a document that is not an object', () => {
    // A function is truthy and not an object, but it can carry a chains property.
    const doc = Object.assign(() => undefined, { chains: { a: { output: 'x' } } })
    expect(resultChains(doc)).toEqual([])
    expect(resultChains(0)).toEqual([])
  })

  it('reads no chains when chains is null or a string', () => {
    expect(resultChains({ chains: null })).toEqual([])
    expect(resultChains({ chains: 'ab' })).toEqual([])
    expect(resultChains({ chains: 0 })).toEqual([])
  })

  it('names a step with an empty or non-string name by its position', () => {
    expect(resultChains({ chains: { a: { steps: [{ name: '' }, { name: 5 }, { name: 'ok' }] } } })).toEqual([
      {
        name: 'a',
        output: undefined,
        steps: [
          { name: 'step 1', output: undefined, error: undefined },
          { name: 'step 2', output: undefined, error: undefined },
          { name: 'ok', output: undefined, error: undefined },
        ],
      },
    ])
  })
})
