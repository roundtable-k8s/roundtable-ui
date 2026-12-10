import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { installStubFetch, matchRoute, stubMatches, takeRequests, takeUnstubbedRequests, type StubRoutes } from './storyFetch'

const real = window.fetch

beforeEach(() => {
  takeRequests()
  takeUnstubbedRequests()
})
afterEach(() => { window.fetch = real })

const req = (method: string, path: string, query: Record<string, string> = {}) => ({ method, path, query })

describe('stubMatches', () => {
  it('a stub without method or query matches any request to its path', () => {
    expect(stubMatches({ reply: { json: 1 } }, req('DELETE', '/api/x', { a: '1' }))).toBe(true)
  })

  it('a method mismatch does not match; method case does not matter', () => {
    expect(stubMatches({ method: 'POST', reply: { json: 1 } }, req('GET', '/api/x'))).toBe(false)
    expect(stubMatches({ method: 'post', reply: { json: 1 } }, req('POST', '/api/x'))).toBe(true)
  })

  it('a missing or different query parameter does not match; extra parameters are allowed', () => {
    const stub = { query: { format: 'json' }, reply: { json: 1 } }
    expect(stubMatches(stub, req('GET', '/api/x'))).toBe(false)
    expect(stubMatches(stub, req('GET', '/api/x', { format: 'yaml' }))).toBe(false)
    expect(stubMatches(stub, req('GET', '/api/x', { format: 'json', extra: '1' }))).toBe(true)
  })

  it('query `true` only requires the parameter to be present', () => {
    const stub = { query: { cursor: true as const }, reply: { json: 1 } }
    expect(stubMatches(stub, req('GET', '/api/x', { cursor: '' }))).toBe(true)
    expect(stubMatches(stub, req('GET', '/api/x'))).toBe(false)
  })
})

describe('matchRoute', () => {
  const routes: StubRoutes = {
    '/api/plain': { json: 'plain' },
    '/api/run': { method: 'POST', reply: { json: 'run' } },
    '/api/manifest': [
      { method: 'GET', query: { format: 'json' }, reply: { json: 'json' } },
      { method: 'GET', reply: { text: 'yaml' } },
    ],
  }

  it('a path-only stub still matches every method and query', () => {
    expect(matchRoute(routes, req('PUT', '/api/plain', { a: '1' }))).toEqual({ reply: { json: 'plain' } })
  })

  it('the first stub of a list that matches answers', () => {
    expect(matchRoute(routes, req('GET', '/api/manifest', { format: 'json' }))).toEqual({ reply: { json: 'json' } })
    expect(matchRoute(routes, req('GET', '/api/manifest'))).toEqual({ reply: { text: 'yaml' } })
  })

  it('a stubbed path with the wrong method is a miss that names what the stub expects', () => {
    expect(matchRoute(routes, req('GET', '/api/run'))).toEqual({ miss: 'stubbed for POST' })
    expect(matchRoute(routes, req('DELETE', '/api/manifest'))).toEqual({ miss: 'stubbed for GET ?format=json, GET' })
  })

  it('an unknown path is a miss without detail', () => {
    expect(matchRoute(routes, req('GET', '/api/nope'))).toEqual({})
  })
})

describe('installStubFetch', () => {
  it('answers a matching request and records method, path and query', async () => {
    installStubFetch({ '/api/run': { method: 'POST', query: { dry: 'true' }, reply: { json: { ok: true } } } })
    const res = await window.fetch('/api/run?dry=true&x=1', { method: 'POST', body: '{}' })
    expect(await res.json()).toEqual({ ok: true })
    expect(takeRequests()).toEqual([{ method: 'POST', path: '/api/run', query: { dry: 'true', x: '1' } }])
    expect(takeUnstubbedRequests()).toEqual([])
  })

  it('a stubbed path requested with the wrong method is unstubbed and fails the story', async () => {
    installStubFetch({ '/api/run': { method: 'POST', reply: { json: {} } } })
    await expect(window.fetch('/api/run')).rejects.toThrow(/unstubbed request to \/api\/run \(stubbed for POST\)/)
    expect(takeUnstubbedRequests()).toEqual(['/api/run (stubbed for POST)'])
    expect(takeRequests()).toEqual([{ method: 'GET', path: '/api/run', query: {} }])
  })

  it('a request missing a required query parameter is unstubbed', async () => {
    installStubFetch({ '/api/m': { query: { format: 'json' }, reply: { json: {} } } })
    await expect(window.fetch('/api/m?format=yaml')).rejects.toThrow(TypeError)
    expect(takeUnstubbedRequests()).toEqual(['/api/m?format=yaml (stubbed for any method ?format=json)'])
  })

  it('path-only stubs keep answering any method; a function still gets the full URL', async () => {
    installStubFetch({ '/api/p': (url) => ({ text: url }) })
    const res = await window.fetch('/api/p?a=1', { method: 'DELETE' })
    expect(await res.text()).toBe('/api/p?a=1')
    expect(takeUnstubbedRequests()).toEqual([])
  })

  it('reads the method of a Request object and names a non-GET unknown path with it', async () => {
    installStubFetch({})
    await expect(window.fetch(new Request('http://localhost/api/nope?x=1', { method: 'PUT' }))).rejects.toThrow(TypeError)
    expect(takeUnstubbedRequests()).toEqual(['PUT /api/nope'])
  })
})
