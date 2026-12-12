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

  it('sends /costs to the open cost panel and keeps the table', () => {
    expect(redirectTarget('/costs', '', '', REDIRECTS)).toBe('/?costs=1')
    expect(redirectTarget('/costs', '?table=x', '', REDIRECTS)).toBe('/?costs=1&table=x')
  })
})

describe('REDIRECTS', () => {
  it('sends /triggers to the Schedules triggers tab, keeping ?table=', () => {
    expect(redirectTarget('/triggers', '?table=x', '', REDIRECTS)).toBe('/schedules?tab=triggers&table=x')
  })
  it('does not move trigger detail routes', () => {
    expect(redirectTarget('/triggers/ns/name', '', '', REDIRECTS)).toBeNull()
  })
  it('sends /roundtables to the Round Tables tab of Missions, keeping ?table=', () => {
    expect(redirectTarget('/roundtables', '?table=x', '', REDIRECTS)).toBe('/missions?tab=tables&table=x')
  })
})

describe('REDIRECTS', () => {
  it('sends /chat and /quests to the Talk tabs with their parameters', () => {
    expect(redirectTarget('/chat', '?knight=a&ns=b&run=c&table=t')).toBe('/talk?tab=chat&knight=a&ns=b&run=c&table=t')
    expect(redirectTarget('/quests', '?table=t')).toBe('/talk?tab=dispatch&table=t')
    expect(Object.keys(REDIRECTS).sort()).toEqual(['/chat', '/costs', '/flow', '/overnight', '/quests', '/queues', '/roundtables', '/running', '/runs', '/triggers'])
  })
})

describe('live routes', () => {
  it('sends /running and /flow to /live keeping the query', () => {
    expect(redirectTarget('/running', '?task=t1&table=a')).toBe('/live?task=t1&table=a')
    expect(redirectTarget('/flow', '?table=a')).toBe('/live?tab=flow&table=a')
    expect(redirectTarget('/flow', '')).toBe('/live?tab=flow')
  })
})
