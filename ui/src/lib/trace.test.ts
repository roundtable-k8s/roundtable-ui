import { describe, it, expect } from 'vitest'
import { traceUrl } from './trace'

const id = '0af7651916cd43dd8448eb211c80319c'

describe('traceUrl', () => {
  it('fills the placeholder', () => {
    expect(traceUrl('https://t.example/trace/{traceId}', id)).toBe(`https://t.example/trace/${id}`)
  })
  it('returns null when a value is missing or unusable', () => {
    expect(traceUrl(undefined, id)).toBeNull()
    expect(traceUrl('https://t.example/{traceId}', undefined)).toBeNull()
    expect(traceUrl('https://t.example/{traceId}', 'short')).toBeNull()
    expect(traceUrl('javascript:alert({traceId})', id)).toBeNull()
    expect(traceUrl('https://t.example/trace', id)).toBeNull()
  })
  it('accepts http as well as https templates', () => {
    expect(traceUrl('http://t.example/trace/{traceId}', id)).toBe(`http://t.example/trace/${id}`)
  })
  it('rejects a trace id with extra characters before or after the 32 hex digits', () => {
    expect(traceUrl('https://t.example/trace/{traceId}', `x${id}`)).toBeNull()
    expect(traceUrl('https://t.example/trace/{traceId}', `${id}0`)).toBeNull()
  })
  it('rejects a template that only mentions https:// after other text', () => {
    expect(traceUrl('see https://t.example/trace/{traceId}', id)).toBeNull()
  })
})
