import { describe, it, expect } from 'vitest'
import { redirectTarget, REDIRECTS } from './redirects'

const map = { '/old': '/new', '/runs': '/history?tab=runs' }

describe('redirectTarget', () => {
  it('returns null for a route that has not moved', () => {
    expect(redirectTarget('/fleet', '?table=a', '', map)).toBeNull()
    expect(redirectTarget('/toString', '', '', map)).toBeNull()
  })
  it('keeps ?table= and every other parameter', () => {
    expect(redirectTarget('/old', '?table=ops&x=1&x=2', '', map)).toBe('/new?table=ops&x=1&x=2')
  })
  it('merges into a target that has its own query, and keeps the hash', () => {
    expect(redirectTarget('/runs', '?table=ops', '#r1', map)).toBe('/history?tab=runs&table=ops#r1')
  })
  it('adds nothing without a query', () => {
    expect(redirectTarget('/old', '', '', map)).toBe('/new')
  })
})

describe('REDIRECTS', () => {
  it('sends /triggers to the Schedules triggers tab, keeping ?table=', () => {
    expect(redirectTarget('/triggers', '?table=x', '', REDIRECTS)).toBe('/schedules?tab=triggers&table=x')
  })
  it('does not move trigger detail routes', () => {
    expect(redirectTarget('/triggers/ns/name', '', '', REDIRECTS)).toBeNull()
  })
})
