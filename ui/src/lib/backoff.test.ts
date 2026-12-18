import { describe, it, expect } from 'vitest'
import { retryAfterOf, shouldBackOff, nextDelay } from './backoff'

describe('retryAfterOf', () => {
  it('returns the Retry-After wait an error carries', () => {
    expect(retryAfterOf({ retryAfterMs: 2000 })).toBe(2000)
  })

  it('is 0 when the error has no Retry-After', () => {
    expect(retryAfterOf({ status: 503 })).toBe(0)
    expect(retryAfterOf(new Error('boom'))).toBe(0)
  })

  it('is 0 for a negative or zero Retry-After', () => {
    expect(retryAfterOf({ retryAfterMs: -5 })).toBe(0)
    expect(retryAfterOf({ retryAfterMs: 0 })).toBe(0)
    // -0 must come back as +0: a zero wait is no wait.
    expect(retryAfterOf({ retryAfterMs: -0 })).toBe(0)
  })

  it('ignores a Retry-After that is not a number', () => {
    expect(retryAfterOf({ retryAfterMs: '5000' })).toBe(0)
    expect(retryAfterOf({ retryAfterMs: 'soon' })).toBe(0)
    expect(retryAfterOf({ retryAfterMs: null })).toBe(0)
  })

  it('reads nothing from values that are not objects', () => {
    expect(retryAfterOf(null)).toBe(0)
    expect(retryAfterOf(undefined)).toBe(0)
    expect(retryAfterOf('rate limited')).toBe(0)
    expect(retryAfterOf(Object.assign(() => {}, { retryAfterMs: 2000 }))).toBe(0)
  })
})

describe('shouldBackOff', () => {
  it('backs off on 5xx', () => {
    expect(shouldBackOff({ status: 500 })).toBe(true)
    expect(shouldBackOff({ status: 503 })).toBe(true)
  })

  it('backs off on 429', () => {
    expect(shouldBackOff({ status: 429 })).toBe(true)
  })

  it('backs off on status 0 (timeout or network failure)', () => {
    expect(shouldBackOff({ status: 0 })).toBe(true)
  })

  it('backs off whenever the error carries a Retry-After', () => {
    expect(shouldBackOff({ retryAfterMs: 2000 })).toBe(true)
    expect(shouldBackOff({ status: 400, retryAfterMs: 2000 })).toBe(true)
  })

  it('does not back off on other client errors or without a status', () => {
    expect(shouldBackOff({ status: 400 })).toBe(false)
    expect(shouldBackOff({ status: 404 })).toBe(false)
    expect(shouldBackOff({ status: 499 })).toBe(false)
    expect(shouldBackOff(new Error('no status'))).toBe(false)
  })

  it('ignores a status that is a string', () => {
    expect(shouldBackOff({ status: '500' })).toBe(false)
  })

  it('does not throw on null and does not back off', () => {
    expect(shouldBackOff(null)).toBe(false)
    expect(shouldBackOff(undefined)).toBe(false)
  })

  it('reads nothing from a function that carries a status', () => {
    expect(shouldBackOff(Object.assign(() => {}, { status: 500 }))).toBe(false)
  })
})

describe('nextDelay', () => {
  it('is the plain interval with no failures and no Retry-After', () => {
    expect(nextDelay(1000, 0)).toBe(1000)
  })

  it('treats a negative failure count as no failures', () => {
    expect(nextDelay(1000, -1)).toBe(1000)
  })

  it('doubles the interval per consecutive failure', () => {
    expect(nextDelay(1000, 1)).toBe(2000)
    expect(nextDelay(1000, 2)).toBe(4000)
  })

  it('caps the backoff at 5 x the interval', () => {
    expect(nextDelay(1000, 10)).toBe(5000)
  })

  it('caps the backoff at 60 s when that is lower', () => {
    expect(nextDelay(30_000, 10)).toBe(60_000)
  })

  it('waits at least the Retry-After', () => {
    expect(nextDelay(1000, 0, 8000)).toBe(8000)
    expect(nextDelay(1000, 1, 500)).toBe(2000)
  })
})
