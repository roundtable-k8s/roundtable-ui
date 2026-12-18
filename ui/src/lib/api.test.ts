import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { parseRetryAfter, ApiError, DEFAULT_TIMEOUT_MS, apiDelete, apiFetch, apiGet, apiGetText, apiGetWithTotal, apiPost, apiPut } from './api'

const fetchMock = vi.fn()

function res(status: number, body: string, statusText = ''): Response {
  return new Response(body, { status, statusText })
}

beforeEach(() => { vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset() })
afterEach(() => { vi.unstubAllGlobals() })

describe('error parsing', () => {
  it('reads message and field from a JSON {error, field} body', async () => {
    fetchMock.mockResolvedValue(res(400, JSON.stringify({ error: 'bad cron', field: 'spec.source.schedule.cron' })))
    const err = await apiGet('/x').catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(400)
    expect(err.message).toBe('bad cron')
    expect(err.field).toBe('spec.source.schedule.cron')
  })

  it('has no field when the JSON body names none', async () => {
    fetchMock.mockResolvedValue(res(500, JSON.stringify({ error: 'boom' })))
    const err = await apiGet('/x').catch((e) => e)
    expect(err.message).toBe('boom')
    expect(err.field).toBeUndefined()
  })

  it('uses a plain-text body as the message, truncated at 300 chars', async () => {
    fetchMock.mockResolvedValue(res(400, 'TTL must be 60-604800 seconds'))
    expect((await apiGet('/x').catch((e) => e)).message).toBe('TTL must be 60-604800 seconds')

    fetchMock.mockResolvedValue(res(502, 'x'.repeat(500)))
    expect((await apiGet('/x').catch((e) => e)).message).toBe('x'.repeat(300))
  })

  it('truncates a JSON body without an error string', async () => {
    const body = JSON.stringify({ detail: 'y'.repeat(500) })
    fetchMock.mockResolvedValue(res(500, body))
    expect((await apiGet('/x').catch((e) => e)).message).toBe(body.slice(0, 300))
  })

  it('falls back to the status line for an empty body', async () => {
    fetchMock.mockResolvedValue(res(503, '', 'Service Unavailable'))
    const err = await apiGet('/x').catch((e) => e)
    expect(err.message).toBe('503 Service Unavailable')
    expect(err.status).toBe(503)
  })

  it('does not throw for 2xx and parses the JSON', async () => {
    fetchMock.mockResolvedValue(res(200, '{"a":1}'))
    expect(await apiGet('/x')).toEqual({ a: 1 })
  })
})

describe('request shape', () => {
  it('apiDelete sends no body and no content-type, and ignores the response', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await expect(apiDelete('/x/1')).resolves.toBeUndefined()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/x/1')
    expect(init.method).toBe('DELETE')
    expect(init.body).toBeUndefined()
    expect(new Headers(init.headers).has('Content-Type')).toBe(false)
  })

  it('apiDelete throws an ApiError on failure', async () => {
    fetchMock.mockResolvedValue(res(404, JSON.stringify({ error: 'gone' })))
    await expect(apiDelete('/x/1')).rejects.toMatchObject({ status: 404, message: 'gone' })
  })

  it('sets JSON content-type only when there is a body', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(res(200, '{}')))
    await apiPost('/x', { a: 1 })
    const [, post] = fetchMock.mock.calls[0]
    expect(post.method).toBe('POST')
    expect(post.body).toBe('{"a":1}')
    expect(new Headers(post.headers).get('Content-Type')).toBe('application/json')

    await apiGet('/x')
    expect(new Headers(fetchMock.mock.calls[1][1].headers).has('Content-Type')).toBe(false)
  })

  it('sends extra headers given to apiPost', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(res(200, '{}')))
    await apiPost('/x', { a: 1 }, { headers: { 'Idempotency-Key': 'abc' } })
    const h = new Headers(fetchMock.mock.calls[0][1].headers)
    expect(h.get('Idempotency-Key')).toBe('abc')
    expect(h.get('Content-Type')).toBe('application/json')
  })

  it('keeps a caller-provided content-type', async () => {
    fetchMock.mockResolvedValue(res(200, ''))
    await apiFetch('/x', { method: 'POST', body: 'a=1', headers: { 'Content-Type': 'text/plain' } })
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('Content-Type')).toBe('text/plain')
  })
})

/** A fetch that never answers until its signal aborts, then rejects with the signal's reason. */
function hang() {
  fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_res, rej) => {
    if (init.signal?.aborted) return rej(init.signal.reason)
    init.signal?.addEventListener('abort', () => rej(init.signal?.reason))
  }))
}

describe('timeouts', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('rejects a request that never answers after the default 30 s', async () => {
    hang()
    let settled = false
    const p = apiGet('/api/fleet?ns=a').catch((e) => { settled = true; throw e })
    const assertion = expect(p).rejects.toMatchObject({ name: 'ApiError', status: 0, message: 'Request timed out after 30 s: GET /api/fleet' })
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await assertion
    expect(vi.getTimerCount()).toBe(0)
  })

  it('honours a per-call timeoutMs and names the method', async () => {
    hang()
    const p = apiPost('/api/x', {}, { timeoutMs: 1500 })
    const assertion = expect(p).rejects.toMatchObject({ status: 0, message: 'Request timed out after 1.5 s: POST /api/x' })
    await vi.advanceTimersByTimeAsync(1500)
    await assertion
  })

  it('timeoutMs 0 disables the timeout', async () => {
    hang()
    let settled = false
    apiGet('/x', { timeoutMs: 0 }).catch(() => { settled = true })
    await vi.advanceTimersByTimeAsync(10 * DEFAULT_TIMEOUT_MS)
    expect(settled).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears the timer once headers arrive', async () => {
    fetchMock.mockResolvedValue(res(200, '{"ok":true}'))
    await expect(apiGet('/x')).resolves.toEqual({ ok: true })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a caller abort rejects with AbortError, not a timeout, and clears the timer', async () => {
    hang()
    const ac = new AbortController()
    const p = apiGet('/x', { signal: ac.signal })
    ac.abort()
    await expect(p).rejects.toMatchObject({ name: 'AbortError' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('an already-aborted signal rejects without a timeout error', async () => {
    hang()
    const ac = new AbortController()
    ac.abort()
    await expect(apiGet('/x', { signal: ac.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('aborts a POST, PUT, DELETE and text GET through the caller signal', async () => {
    hang()
    const ac = new AbortController()
    const calls = [
      apiPost('/x', {}, { signal: ac.signal }),
      apiPut('/x', {}, { signal: ac.signal }),
      apiDelete('/x', { signal: ac.signal }),
      apiGetText('/x', { signal: ac.signal }),
    ]
    ac.abort()
    for (const c of calls) await expect(c).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('passes the caller signal and not the timeoutMs option to fetch', async () => {
    fetchMock.mockResolvedValue(res(200, '{}'))
    await apiGet('/x', { timeoutMs: 5, headers: { 'X-A': '1' } })
    const init = fetchMock.mock.calls[0][1]
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(init).not.toHaveProperty('timeoutMs')
    expect(new Headers(init.headers).get('X-A')).toBe('1')
  })
})

describe('non-JSON answers', () => {
  it('turns a 200 HTML page into a readable ApiError', async () => {
    fetchMock.mockResolvedValue(res(200, '<!doctype html><html></html>'))
    const err = await apiGet('/api/fleet?x=1').catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).not.toBeInstanceOf(SyntaxError)
    expect(err.status).toBe(200)
    expect(err.message).toBe('The server did not answer with JSON for /api/fleet (the session may have expired or the API is out of date)')
  })

  it('an empty 2xx body is an error for apiGet', async () => {
    fetchMock.mockResolvedValue(res(200, ''))
    await expect(apiGet('/x')).rejects.toMatchObject({ status: 200, message: expect.stringContaining('did not answer with JSON for /x') })
  })

  it('apiPost and apiPut return null for an empty 204 body', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await expect(apiPost('/x', {})).resolves.toBeNull()
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await expect(apiPut('/x', {})).resolves.toBeNull()
  })

  it('apiPost still rejects non-JSON 2xx text', async () => {
    fetchMock.mockResolvedValue(res(200, 'OK'))
    await expect(apiPost('/x', {})).rejects.toMatchObject({ status: 200, message: expect.stringContaining('did not answer with JSON') })
  })

  it('apiGetText returns the text and honours an error body', async () => {
    fetchMock.mockResolvedValue(res(200, 'log line'))
    await expect(apiGetText('/x')).resolves.toBe('log line')
    fetchMock.mockResolvedValue(res(404, JSON.stringify({ error: 'no pod' })))
    await expect(apiGetText('/x')).rejects.toMatchObject({ status: 404, message: 'no pod' })
  })
})

describe('401 and 403 without a body message', () => {
  it('say not signed in or not allowed and keep the status', async () => {
    fetchMock.mockResolvedValue(res(401, '', 'Unauthorized'))
    const err = await apiGet('/x').catch((e) => e)
    expect(err.status).toBe(401)
    expect(err.message).toBe('Not signed in or not allowed (401 Unauthorized)')

    fetchMock.mockResolvedValue(res(403, ''))
    expect((await apiGet('/x').catch((e) => e)).message).toBe('Not signed in or not allowed (403)')
    const forbidden = await apiGet('/x').catch((e) => e)
    expect(forbidden.status).toBe(403)
    expect(forbidden.message).toContain('Not signed in or not allowed')
  })

  it('keep the server message when the body has one', async () => {
    fetchMock.mockResolvedValue(res(403, JSON.stringify({ error: 'namespace forbidden' }), 'Forbidden'))
    expect((await apiGet('/x').catch((e) => e)).message).toBe('namespace forbidden')
  })

  it('other statuses still show the status line', async () => {
    fetchMock.mockResolvedValue(res(500, '', 'Internal Server Error'))
    expect((await apiGet('/x').catch((e) => e)).message).toBe('500 Internal Server Error')
  })
})

describe('caller abort after headers', () => {
  it('still cancels the body read', async () => {
    const ctl = new AbortController()
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      const body = new ReadableStream({
        start(c) { init.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))) },
      })
      return Promise.resolve(new Response(body, { status: 200 }))
    })
    const response = await apiFetch('/x', { signal: ctl.signal })
    const read = response.text()
    ctl.abort()
    await expect(read).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('parseRetryAfter (#628)', () => {
  it('reads seconds, HTTP dates and caps at 120 s', () => {
    expect(parseRetryAfter('30')).toBe(30_000)
    expect(parseRetryAfter('9999')).toBe(120_000)
    expect(parseRetryAfter(new Date(1_000_000 + 5000).toUTCString(), 1_000_000)).toBe(5000)
    expect(parseRetryAfter('garbage')).toBeUndefined()
    expect(parseRetryAfter(null)).toBeUndefined()
  })
})

describe('ApiError retryAfterMs (#628)', () => {
  it('carries Retry-After from a 429', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"error":"Rate limit exceeded"}', { status: 429, headers: { 'Retry-After': '30' } }))
    const e = await apiGet('/api/x').catch((x) => x)
    expect(e).toBeInstanceOf(ApiError)
    expect(e.retryAfterMs).toBe(30_000)
  })
})

describe('parseRetryAfter edge cases', () => {
  it('trims whitespace and treats blank as absent', () => {
    expect(parseRetryAfter('  30  ')).toBe(30_000)
    expect(parseRetryAfter('   ')).toBeUndefined()
  })

  it('accepts only whole-number seconds, not numbers with other text around them', () => {
    expect(parseRetryAfter('30abc')).toBeUndefined()
    expect(parseRetryAfter('abc30')).toBeUndefined()
  })
})

describe('error body edge cases', () => {
  it('falls back to the status line for a whitespace-only body', async () => {
    fetchMock.mockResolvedValue(res(503, ' \n ', 'Service Unavailable'))
    expect((await apiGet('/x').catch((e) => e)).message).toBe('503 Service Unavailable')
  })

  it('ignores a field that is not a non-empty string', async () => {
    for (const field of [5, '', null, true]) {
      fetchMock.mockResolvedValue(res(400, JSON.stringify({ error: 'bad', field })))
      const err = await apiGet('/x').catch((e) => e)
      expect(err.message).toBe('bad')
      expect(err.field).toBeUndefined()
    }
  })

  it('surfaces a JSON null body as text', async () => {
    fetchMock.mockResolvedValue(res(500, 'null'))
    const err = await apiGet('/x').catch((e) => e)
    expect(err.message).toBe('null')
    expect(err.field).toBeUndefined()
  })

  it('copes with a response that has no headers', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, statusText: 'Oops', text: async () => '' })
    const err = await apiGet('/x').catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.message).toBe('500 Oops')
    expect(err.retryAfterMs).toBeUndefined()
  })
})

describe('caller signal listener', () => {
  it('registers a one-shot abort listener', async () => {
    const ctl = new AbortController()
    const add = vi.spyOn(ctl.signal, 'addEventListener')
    fetchMock.mockResolvedValue(res(200, '{}'))
    await apiGet('/x', { signal: ctl.signal })
    expect(add).toHaveBeenCalledWith('abort', expect.any(Function), { once: true })
  })

  it('removes the listener when the request fails, but keeps it on success', async () => {
    const ctl = new AbortController()
    const remove = vi.spyOn(ctl.signal, 'removeEventListener')
    fetchMock.mockResolvedValue(res(200, '{}'))
    await apiGet('/x', { signal: ctl.signal })
    expect(remove).not.toHaveBeenCalled()

    fetchMock.mockRejectedValue(new TypeError('network'))
    await expect(apiGet('/x', { signal: ctl.signal })).rejects.toThrow('network')
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function))
  })

  it('forwards the caller abort reason to fetch', async () => {
    const ctl = new AbortController()
    let seen: AbortSignal | undefined
    fetchMock.mockImplementation((_u: string, init: RequestInit) => {
      seen = init.signal ?? undefined
      return Promise.resolve(res(200, '{}'))
    })
    await apiGet('/x', { signal: ctl.signal })
    ctl.abort('stop')
    expect(seen?.aborted).toBe(true)
    expect(seen?.reason).toBe('stop')
  })
})

describe('empty and total answers', () => {
  it('treats a whitespace-only 2xx body as empty for apiPost', async () => {
    fetchMock.mockResolvedValue(res(200, '  \n '))
    expect(await apiPost('/x', {})).toBeNull()
  })

  it('apiGetWithTotal returns X-Total-Count only when it is a positive number', async () => {
    const cases: Array<[string | null, number | null]> = [
      [null, null], ['0', null], ['-3', null], ['abc', null], ['Infinity', null], ['', null], ['7', 7],
    ]
    for (const [header, want] of cases) {
      const headers = header === null ? {} : { 'X-Total-Count': header }
      fetchMock.mockResolvedValue(new Response('[1,2]', { status: 200, headers }))
      expect(await apiGetWithTotal('/x')).toEqual({ items: [1, 2], total: want })
    }
  })

  it('apiGetWithTotal throws an ApiError on a non-2xx answer', async () => {
    fetchMock.mockResolvedValue(res(500, '{"error":"boom"}'))
    await expect(apiGetWithTotal('/x')).rejects.toMatchObject({ status: 500, message: 'boom' })
  })
})

describe('apiPut', () => {
  it('sends a PUT with the JSON body and throws on failure', async () => {
    fetchMock.mockResolvedValue(res(200, '{"ok":true}'))
    expect(await apiPut('/x', { a: 1 })).toEqual({ ok: true })
    const [, init] = fetchMock.mock.calls[0]
    expect(init.method).toBe('PUT')
    expect(init.body).toBe('{"a":1}')

    fetchMock.mockResolvedValue(res(409, '{"error":"conflict"}'))
    await expect(apiPut('/x', {})).rejects.toMatchObject({ status: 409, message: 'conflict' })
  })
})
