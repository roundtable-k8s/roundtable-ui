import { describe, it, expect } from 'vitest'
import { sessionHistoryKey, sessionQuery, sessionPod, sessionLabel } from './helpers'
import type { SessionHistoryItem } from '../../hooks/useKnightSession'

const item = (over: Partial<SessionHistoryItem>): SessionHistoryItem =>
  ({ id: '019f4162-77c7', startedAt: null, entryCount: 1, messageCount: 1, firstPrompt: '', sizeBytes: null, ...over })

describe('per-pod session selection (#219)', () => {
  it('keys a past session by its pod so the same pod is asked for the transcript', () => {
    const key = sessionHistoryKey(item({ pod: 'galahad-7d9f-abc' }))
    expect(key).toBe('galahad-7d9f-abc/019f4162-77c7')
    expect(sessionQuery(key)).toBe('id=019f4162-77c7&pod=galahad-7d9f-abc')
    expect(sessionPod(key)).toBe('galahad-7d9f-abc')
  })

  it('keeps the bare id when the API did not report a pod (older runtime)', () => {
    const key = sessionHistoryKey(item({}))
    expect(key).toBe('019f4162-77c7')
    expect(sessionQuery(key)).toBe('id=019f4162-77c7')
    expect(sessionPod(key)).toBeNull()
  })

  it('gives the same id on two pods distinct keys', () => {
    expect(sessionHistoryKey(item({ pod: 'a' }))).not.toBe(sessionHistoryKey(item({ pod: 'b' })))
  })

  it('encodes the id and pod in the query', () => {
    expect(sessionQuery('p&x/a b')).toBe('id=a%20b&pod=p%26x')
  })
})

describe('sessionLabel', () => {
  it('names the message count and the opening prompt, cut to 60 characters', () => {
    const label = sessionLabel(item({ messageCount: 4, firstPrompt: 'x'.repeat(80) }))
    expect(label).toBe(`unknown time · 4 msgs — ${'x'.repeat(60)}`)
  })

  it('leaves the prompt out when there is none', () => {
    expect(sessionLabel(item({ messageCount: 2 }))).toBe('unknown time · 2 msgs')
  })
})
