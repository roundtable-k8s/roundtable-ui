import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import type { ReactNode } from 'react'
import { useSessionData } from './useSessionData'
import { apiGet, apiFetch, ApiError } from '../../lib/api'
import { SESSION_TIMEOUT_MS } from '../../hooks/useKnightSession'
import type { Knight } from '../../hooks/useFleet'

vi.mock('../../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../../lib/api')>('../../lib/api')
  return { ...actual, apiGet: vi.fn(), apiFetch: vi.fn() }
})

const knights = [{ name: 'galahad' }, { name: 'percival' }] as Knight[]
const mGet = vi.mocked(apiGet)
const mFetch = vi.mocked(apiFetch)

function render(url = '/sessions', k: Knight[] = knights) {
  const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
  return renderHook(() => useSessionData(k), { wrapper })
}

const abortErr = () => Object.assign(new Error('aborted'), { name: 'AbortError' })
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

type Routes = Record<string, (url: string, init?: RequestInit) => unknown>
function route(routes: Routes) {
  mGet.mockImplementation(((url: string, init?: RequestInit) => {
    for (const [k, fn] of Object.entries(routes)) {
      if (url.includes(k)) {
        try { return Promise.resolve(fn(url, init)) } catch (e) { return Promise.reject(e) }
      }
    }
    return Promise.reject(new ApiError(404, 'nf'))
  }) as never)
}
const calls = (frag: string) => mGet.mock.calls.filter(c => (c[0] as string).includes(frag))

beforeEach(() => {
  mGet.mockReset()
  mFetch.mockReset()
})

describe('useSessionData defaults and knight selection', () => {
  it('starts on the timeline view, empty, live session', async () => {
    route({ 'type=history': () => ({ sessions: [] }), 'type=stats': () => ({ knight: 'galahad' }), 'type=recent': () => ({ entries: [] }) })
    const { result } = render('/sessions', [])
    expect(result.current.view).toBe('timeline')
    expect(result.current.selectedKnight).toBe('')
    expect(result.current.selectedSession).toBe('live')
    expect(result.current.isArchived).toBe(false)
    expect(result.current.sessions).toEqual([])
    expect(result.current.filteredEntries).toEqual([])
    expect(result.current.tree).toEqual([])
    expect(result.current.loading).toBe(false)
    expect(result.current.filterType).toBe('')
    expect(result.current.searchQuery).toBe('')
    expect(result.current.podGone).toBeNull()
    expect(result.current.archivedMeta).toBeNull()
    expect(mGet).not.toHaveBeenCalled()
  })

  it('selects the first knight and loads stats, history and entries', async () => {
    route({
      'type=history': () => ({ sessions: [{ id: 's1', pod: 'p1', messageCount: 1 }] }),
      'type=stats': () => ({ knight: 'galahad', supported: false }),
      'type=recent': () => ({ entries: [{ id: 'e1', type: 'message' }] }),
    })
    const { result } = render()
    await waitFor(() => expect(result.current.selectedKnight).toBe('galahad'))
    await waitFor(() => expect(result.current.sessions).toHaveLength(1))
    await waitFor(() => expect(result.current.filteredEntries).toHaveLength(1))
    expect(result.current.stats?.supported).toBe(true)
    expect(result.current.groupedSessions.length).toBeGreaterThan(0)
    const opts = calls('type=history')[0][1] as { timeoutMs: number; signal: AbortSignal }
    expect(opts.timeoutMs).toBe(SESSION_TIMEOUT_MS)
    expect(opts.signal).toBeInstanceOf(AbortSignal)
    expect(calls('type=recent')[0][0]).toBe('/api/fleet/galahad/session?type=recent&limit=100')
    expect(calls('type=recent')[0][1]).toMatchObject({ timeoutMs: SESSION_TIMEOUT_MS })
    expect(result.current.loading).toBe(false)
  })

  it('switching knight clears the previous knight state and returns to live', async () => {
    route({
      'type=history': () => ({ sessions: [] }),
      'type=stats': () => ({ knight: 'x' }),
      'type=recent': () => ({ entries: [{ id: 'e1', type: 'message' }] }),
    })
    const { result } = render()
    await waitFor(() => expect(result.current.filteredEntries).toHaveLength(1))
    // block the next knight's requests so we can observe the cleared state
    mGet.mockImplementation(() => new Promise(() => {}))
    act(() => result.current.setSelectedSession('p/old'))
    act(() => result.current.setSelectedKnight('percival'))
    expect(result.current.selectedKnight).toBe('percival')
    expect(result.current.selectedSession).toBe('live')
    expect(result.current.stats).toBeNull()
    expect(result.current.filteredEntries).toEqual([])
    expect(result.current.archivedMeta).toBeNull()
    expect(result.current.podGone).toBeNull()
    expect(result.current.error).toBeNull()
  })

  it('picks the first knight once the fleet loads', async () => {
    route({ 'type=history': () => ({}), 'type=stats': () => ({}), 'type=recent': () => ({}) })
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={['/sessions']}>{children}</MemoryRouter>
    let fleet: Knight[] = []
    const hook = renderHook(() => useSessionData(fleet), { wrapper })
    expect(hook.result.current.selectedKnight).toBe('')
    fleet = knights
    hook.rerender()
    await waitFor(() => expect(hook.result.current.selectedKnight).toBe('galahad'))
  })
})

describe('useSessionData ?knight= deep link', () => {
  beforeEach(() => {
    route({ 'type=history': () => ({ sessions: [] }), 'type=stats': () => ({}), 'type=recent': () => ({ entries: [] }) })
  })

  it.each([
    ['uppercase is lowercased', '/sessions?knight=PERCIVAL', 'percival'],
    ['leading dash rejected', '/sessions?knight=-bad', 'galahad'],
    ['trailing junk rejected', '/sessions?knight=ok!', 'galahad'],
    ['leading junk rejected', '/sessions?knight=!ok', 'galahad'],
    ['63 chars accepted', `/sessions?knight=${'a'.repeat(63)}`, 'a'.repeat(63)],
    ['64 chars rejected', `/sessions?knight=${'a'.repeat(64)}`, 'galahad'],
  ])('%s', async (_n, url, want) => {
    const { result } = render(url)
    await waitFor(() => expect(result.current.selectedKnight).toBe(want))
  })

  it('applies a link that names a different knight than the current one', async () => {
    const { result, rerender } = render('/sessions?knight=percival')
    await waitFor(() => expect(result.current.selectedKnight).toBe('percival'))
    await waitFor(() => expect(calls('/api/fleet/percival/session?type=history').length).toBeGreaterThan(0))
    expect(calls('/api/fleet/percival/session?type=history').length).toBeGreaterThan(0)
    expect(calls('/api/fleet/galahad/')).toHaveLength(0)
    rerender()
  })

  it('follows an in-app navigation to a different ?knight= while mounted', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={['/sessions?knight=galahad']}>{children}</MemoryRouter>
    const { result } = renderHook(() => ({ d: useSessionData(knights), nav: useNavigate() }), { wrapper })
    await waitFor(() => expect(result.current.d.selectedKnight).toBe('galahad'))
    await waitFor(() => expect(calls('/api/fleet/galahad/session?type=history').length).toBeGreaterThan(0))
    act(() => result.current.nav('/sessions?knight=percival'))
    await waitFor(() => expect(result.current.d.selectedKnight).toBe('percival'))
    await waitFor(() => expect(calls('/api/fleet/percival/session?type=history').length).toBeGreaterThan(0))
    expect(result.current.d.selectedSession).toBe('live')
  })

  it('selects the session the link points at', async () => {
    route({
      'type=history': () => ({ sessions: [{ id: 's1', pod: 'pod-a', runId: 'r1', messageCount: 2, startedAt: '2026-01-01T00:00:00Z' }] }),
      'type=stats': () => ({}),
      'type=session&': () => ({ entries: [{ id: 'a1', type: 'message' }], total: 1, hasMore: false }),
    })
    mFetch.mockResolvedValue(json(200, { entries: [{ id: 'a1', type: 'message' }], total: 1, hasMore: false }))
    const { result } = render('/sessions?knight=percival&pod=pod-a&runId=r1')
    await waitFor(() => expect(result.current.selectedSession).toBe('pod-a/s1'))
    expect(result.current.isArchived).toBe(true)
    expect(result.current.linkNotice).toBeNull()
    expect(mFetch).toHaveBeenCalled()
  })
})

describe('useSessionData link pod probe', () => {
  const link = '/sessions?knight=percival&pod=pod-a&runId=run-1'
  beforeEach(() => {
    route({ 'type=history': () => ({ sessions: [] }), 'type=stats': () => ({}), 'type=recent': () => ({ entries: [] }) })
  })

  it('reports a scaled-away pod as gone', async () => {
    mFetch.mockResolvedValue(json(410, { podGone: true, pod: 'pod-a' }))
    const { result } = render(link)
    await waitFor(() => expect(result.current.podGone).toBe('pod-a'))
    expect(mFetch.mock.calls[0][0]).toBe('/api/fleet/percival/session?type=stats&pod=pod-a')
    expect(mFetch.mock.calls[0][1]).toMatchObject({ timeoutMs: SESSION_TIMEOUT_MS })
    expect(result.current.linkNotice).toBeNull()
  })

  it('tells the user when the pod could not be reached (network error)', async () => {
    mFetch.mockRejectedValue(new Error('net'))
    const { result } = render(link)
    await waitFor(() => expect(result.current.linkNotice).toBe('Could not reach pod pod-a to check; showing the live session.'))
    expect(result.current.podGone).toBeNull()
  })

  it('tells the user when the pod answered with an error status', async () => {
    mFetch.mockResolvedValue(json(500, {}))
    const { result } = render(link)
    await waitFor(() => expect(result.current.linkNotice).toMatch(/^Could not reach pod pod-a/))
  })

  it('says no session was found, naming the run', async () => {
    mFetch.mockResolvedValue(json(200, {}))
    const { result } = render(link)
    await waitFor(() => expect(result.current.linkNotice).toBe('No session found for pod pod-a in run run-1; showing the live session.'))
  })

  it('says no session was found without a run id', async () => {
    mFetch.mockResolvedValue(json(200, {}))
    const { result } = render('/sessions?knight=percival&pod=pod-a')
    await waitFor(() => expect(result.current.linkNotice).toBe('No session found for pod pod-a; showing the live session.'))
  })

  it('ignores a probe abort without setting a notice', async () => {
    mFetch.mockRejectedValue(abortErr())
    const { result } = render(link)
    await waitFor(() => expect(mFetch).toHaveBeenCalled())
    await act(async () => { await Promise.resolve() })
    expect(result.current.linkNotice).toBeNull()
    expect(result.current.podGone).toBeNull()
    expect(result.current.sessions).toEqual([])
  })

  it('does not apply a stale probe answer after the knight changed', async () => {
    let release: (r: Response) => void = () => {}
    mFetch.mockImplementation(() => new Promise<Response>(r => { release = r }))
    const { result } = render(link)
    await waitFor(() => expect(mFetch).toHaveBeenCalled())
    act(() => result.current.setSelectedKnight('galahad'))
    await act(async () => { release(json(410, { podGone: true, pod: 'pod-a' })); await Promise.resolve() })
    expect(result.current.podGone).toBeNull()
    expect(result.current.linkNotice).toBeNull()
  })

  it('drops the link target after the user leaves the linked knight', async () => {
    mFetch.mockResolvedValue(json(200, {}))
    const { result } = render(link)
    await waitFor(() => expect(result.current.linkNotice).not.toBeNull())
    mFetch.mockClear()
    act(() => result.current.setSelectedKnight('galahad'))
    await waitFor(() => expect(calls('/api/fleet/galahad/session?type=history').length).toBeGreaterThan(0))
    await act(async () => { await Promise.resolve() })
    expect(mFetch).not.toHaveBeenCalled()
    expect(result.current.linkNotice).toBeNull()
  })
})

describe('useSessionData history list', () => {
  it('empties the list when the history request fails', async () => {
    route({
      'type=history': () => { throw new ApiError(500, 'x') },
      'type=stats': () => ({}),
      'type=recent': () => ({ entries: [] }),
    })
    const { result } = render()
    await waitFor(() => expect(calls('type=history')).toHaveLength(1))
    await act(async () => { await Promise.resolve() })
    expect(result.current.sessions).toEqual([])
  })

  it('a failing history request with a ?pod= link falls back to an empty list and still probes the pod', async () => {
    route({
      'type=history': () => { throw new ApiError(500, 'x') },
      'type=stats': () => ({}),
      'type=recent': () => ({ entries: [] }),
    })
    mFetch.mockResolvedValue(json(200, {}))
    const { result } = render('/sessions?knight=percival&pod=pod-a&runId=run-1')
    await waitFor(() => expect(result.current.linkNotice).toBe('No session found for pod pod-a in run run-1; showing the live session.'))
    expect(result.current.sessions).toEqual([])
  })

  it('treats a missing sessions field as an empty list', async () => {
    route({ 'type=history': () => ({}), 'type=stats': () => ({}), 'type=recent': () => ({ entries: [] }) })
    const { result } = render()
    await waitFor(() => expect(calls('type=history')).toHaveLength(1))
    await act(async () => { await Promise.resolve() })
    expect(result.current.sessions).toEqual([])
  })

  it('ignores the history answer after the knight changed', async () => {
    let release: (v: unknown) => void = () => {}
    route({ 'type=stats': () => ({}), 'type=recent': () => ({ entries: [] }) })
    mGet.mockImplementationOnce(() => new Promise(r => { release = r }) as never)
    const { result } = render()
    await waitFor(() => expect(mGet).toHaveBeenCalled())
    mGet.mockClear()
    route({ 'type=history': () => ({ sessions: [] }), 'type=stats': () => ({}), 'type=recent': () => ({ entries: [] }) })
    act(() => result.current.setSelectedKnight('percival'))
    await waitFor(() => expect(calls('/api/fleet/percival/session?type=history')).toHaveLength(1))
    await act(async () => { release({ sessions: [{ id: 'old', pod: 'x', messageCount: 1 }] }); await Promise.resolve() })
    expect(result.current.sessions).toEqual([])
  })

  it('aborts the in-flight history request on unmount, and ignores the abort', async () => {
    let signal: AbortSignal | undefined
    route({
      'type=history': (_u, init) => { signal = init?.signal as AbortSignal; return new Promise(() => {}) },
      'type=stats': () => ({}),
      'type=recent': () => ({ entries: [] }),
    })
    const { unmount } = render()
    await waitFor(() => expect(signal).toBeDefined())
    expect(signal!.aborted).toBe(false)
    unmount()
    expect(signal!.aborted).toBe(true)
  })

  it('keeps the list when the history request is aborted', async () => {
    let abort = false
    route({ 'type=history': () => { if (abort) throw abortErr(); return { sessions: [{ id: 's1', pod: 'p1', messageCount: 1 }] } }, 'type=stats': () => ({}), 'type=recent': () => ({ entries: [] }) })
    const { result } = render()
    await waitFor(() => expect(result.current.sessions).toHaveLength(1))
    abort = true
    act(() => result.current.setSelectedKnight('percival'))
    await waitFor(() => expect(calls('/api/fleet/percival/session?type=history')).toHaveLength(1))
    await act(async () => { await new Promise(r => setTimeout(r, 20)) })
    expect(result.current.sessions).toHaveLength(1)
  })
})

describe('useSessionData fetchData', () => {
  it('stats: unsupported (404) shows a not-supported stats object without an error', async () => {
    route({
      'type=history': () => ({ sessions: [] }),
      'type=stats': () => { throw new ApiError(404, 'x') },
      'type=recent': () => ({ entries: [] }),
    })
    const { result } = render()
    await waitFor(() => expect(result.current.stats?.supported).toBe(false))
    expect(result.current.stats).toMatchObject({ knight: 'galahad', session: null, runtime: { uptime: 0, activeTasks: 0, model: '' } })
    expect(result.current.error).toBeNull()
  })

  it('stats: empty answer is not-supported with a zeroed runtime', async () => {
    route({ 'type=history': () => ({ sessions: [] }), 'type=stats': () => null, 'type=recent': () => ({ entries: [] }) })
    const { result } = render()
    await waitFor(() => expect(result.current.stats?.supported).toBe(false))
    expect(result.current.stats).toMatchObject({ knight: 'galahad', session: null, runtime: { uptime: 0, activeTasks: 0, model: '' } })
  })

  it('stats: transient failure shows the message and no stats', async () => {
    route({
      'type=history': () => ({ sessions: [] }),
      'type=stats': () => { throw new ApiError(504, 'x') },
      'type=recent': () => ({ entries: [] }),
    })
    const { result } = render()
    await waitFor(() => expect(result.current.error).toBe('The knight did not answer in time. Try again shortly.'))
    expect(result.current.stats).toBeNull()
  })

  it('stats: an aborted request is ignored', async () => {
    route({
      'type=history': () => ({ sessions: [] }),
      'type=stats': () => { throw abortErr() },
      'type=recent': () => ({ entries: [] }),
    })
    const { result } = render()
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => { await Promise.resolve() })
    expect(result.current.error).toBeNull()
    expect(result.current.stats).toBeNull()
  })

  it('tree view loads nodes and builds the tree', async () => {
    route({
      'type=history': () => ({ sessions: [] }),
      'type=stats': () => ({}),
      'type=tree': () => ({ nodes: [{ id: 'n1', parentId: null }, { id: 'n2', parentId: 'n1' }] }),
      'type=recent': () => ({ entries: [] }),
    })
    const { result } = render()
    await waitFor(() => expect(result.current.selectedKnight).toBe('galahad'))
    act(() => result.current.setView('tree'))
    await waitFor(() => expect(result.current.tree).toHaveLength(1))
    expect(result.current.tree[0].children).toHaveLength(1)
    expect(calls('type=tree')[0][0]).toBe('/api/fleet/galahad/session?type=tree')
    expect(calls('type=tree')[0][1]).toMatchObject({ timeoutMs: SESSION_TIMEOUT_MS })
  })

  it('tree view with no nodes field yields an empty tree', async () => {
    route({ 'type=history': () => ({ sessions: [] }), 'type=stats': () => ({}), 'type=tree': () => ({}), 'type=recent': () => ({ entries: [] }) })
    const { result } = render()
    await waitFor(() => expect(result.current.selectedKnight).toBe('galahad'))
    act(() => result.current.setView('tree'))
    await waitFor(() => expect(calls('type=tree')).toHaveLength(1))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.tree).toEqual([])
  })

  it('missing entries field yields an empty list', async () => {
    route({ 'type=history': () => ({ sessions: [] }), 'type=stats': () => ({}), 'type=recent': () => ({}) })
    const { result } = render()
    await waitFor(() => expect(result.current.loading).toBe(false))
    await waitFor(() => expect(calls('type=recent')).toHaveLength(1))
    expect(result.current.filteredEntries).toEqual([])
  })

  it('an unsupported entries request clears entries quietly (timeline and tree)', async () => {
    let unsupported = false
    route({
      'type=history': () => ({ sessions: [] }),
      'type=stats': () => ({}),
      'type=tree': () => { if (unsupported) throw new ApiError(404, 'x'); return { nodes: [{ id: 'n1', parentId: null }] } },
      'type=recent': () => { if (unsupported) throw new ApiError(404, 'x'); return { entries: [{ id: 'e1', type: 'message' }] } },
    })
    const { result } = render()
    await waitFor(() => expect(result.current.filteredEntries).toHaveLength(1))
    act(() => result.current.setView('tree'))
    await waitFor(() => expect(result.current.tree).toHaveLength(1))
    unsupported = true
    await act(async () => { await result.current.fetchData() })
    expect(result.current.tree).toEqual([])
    expect(result.current.error).toBeNull()
    act(() => result.current.setView('timeline'))
    await waitFor(() => expect(result.current.filteredEntries).toHaveLength(0))
    expect(result.current.error).toBeNull()
  })

  it('a failed entries request reports an error and stops loading', async () => {
    route({
      'type=history': () => ({ sessions: [] }),
      'type=stats': () => ({}),
      'type=recent': () => { throw new ApiError(503, 'x') },
    })
    const { result } = render()
    await waitFor(() => expect(result.current.error).toBe('Session data is temporarily unavailable. Try again shortly.'))
    expect(result.current.loading).toBe(false)
  })

  it('an aborted entries request is ignored', async () => {
    route({
      'type=history': () => ({ sessions: [] }),
      'type=stats': () => ({}),
      'type=recent': () => { throw abortErr() },
    })
    const { result } = render()
    await waitFor(() => expect(calls('type=recent')).toHaveLength(1))
    await act(async () => { await Promise.resolve() })
    expect(result.current.error).toBeNull()
  })

  it('sets loading while fetching', async () => {
    let release: (v: unknown) => void = () => {}
    route({ 'type=history': () => ({ sessions: [] }), 'type=stats': () => ({}), 'type=recent': () => new Promise(r => { release = r }) })
    const { result } = render()
    await waitFor(() => expect(result.current.loading).toBe(true))
    await act(async () => { release({ entries: [] }); await Promise.resolve() })
    await waitFor(() => expect(result.current.loading).toBe(false))
  })

  it('clears a previous error when fetching again', async () => {
    let fail = true
    route({
      'type=history': () => ({ sessions: [] }),
      'type=stats': () => ({}),
      'type=recent': () => { if (fail) throw new ApiError(503, 'x'); return { entries: [] } },
    })
    const { result } = render()
    await waitFor(() => expect(result.current.error).not.toBeNull())
    fail = false
    await act(async () => { await result.current.fetchData() })
    expect(result.current.error).toBeNull()
  })

  it('does nothing without a selected knight', async () => {
    route({})
    const { result } = render('/sessions', [])
    await act(async () => { await result.current.fetchData() })
    expect(mGet).not.toHaveBeenCalled()
    expect(result.current.loading).toBe(false)
  })

  it('a newer fetch aborts the older one and its answer is dropped', async () => {
    const resolvers: Array<(v: unknown) => void> = []
    const signals: AbortSignal[] = []
    route({
      'type=history': () => ({ sessions: [] }),
      'type=stats': () => ({}),
      'type=recent': (_u, init) => new Promise(r => { resolvers.push(r); signals.push(init!.signal as AbortSignal) }),
    })
    const { result } = render()
    await waitFor(() => expect(resolvers).toHaveLength(1))
    let second: Promise<void> = Promise.resolve()
    act(() => { second = result.current.fetchData() })
    await waitFor(() => expect(resolvers).toHaveLength(2))
    expect(signals[0].aborted).toBe(true)
    expect(signals[1].aborted).toBe(false)
    await act(async () => { resolvers[0]({ entries: [{ id: 'old', type: 'message' }] }); await Promise.resolve() })
    expect(result.current.filteredEntries).toEqual([])
    expect(result.current.loading).toBe(true)
    await act(async () => { resolvers[1]({ entries: [{ id: 'new', type: 'message' }] }); await second })
    expect(result.current.filteredEntries.map(e => e.id)).toEqual(['new'])
    expect(result.current.loading).toBe(false)
  })

  it('aborts the in-flight fetch on unmount', async () => {
    let signal: AbortSignal | undefined
    route({
      'type=history': () => ({ sessions: [] }),
      'type=stats': () => ({}),
      'type=recent': (_u, init) => { signal = init!.signal as AbortSignal; return new Promise(() => {}) },
    })
    const { unmount } = render()
    await waitFor(() => expect(signal).toBeDefined())
    unmount()
    expect(signal!.aborted).toBe(true)
  })

  it('drops the stats answer of a superseded fetch', async () => {
    const resolvers: Array<(v: unknown) => void> = []
    route({
      'type=history': () => ({ sessions: [] }),
      'type=stats': () => new Promise(r => { resolvers.push(r) }),
      'type=recent': () => ({ entries: [] }),
    })
    const { result } = render()
    await waitFor(() => expect(resolvers).toHaveLength(1))
    act(() => { void result.current.fetchData() })
    await waitFor(() => expect(resolvers).toHaveLength(2))
    await act(async () => { resolvers[0]({ knight: 'old' }); await Promise.resolve() })
    expect(result.current.stats).toBeNull()
    await act(async () => { resolvers[1]({ knight: 'new' }); await Promise.resolve() })
    await waitFor(() => expect(result.current.stats?.knight).toBe('new'))
  })
})

describe('useSessionData archived session', () => {
  async function archived(res: Response | Promise<Response>) {
    route({ 'type=history': () => ({ sessions: [] }), 'type=stats': () => ({}), 'type=recent': () => ({ entries: [] }), 'type=tree': () => ({ nodes: [] }) })
    mFetch.mockImplementation(() => Promise.resolve(res).then(r => r.clone()))
    const hook = render()
    await waitFor(() => expect(hook.result.current.selectedKnight).toBe('galahad'))
    await waitFor(() => expect(calls('type=recent')).toHaveLength(1))
    mGet.mockClear()
    act(() => hook.result.current.setSelectedSession('pod-a/s 1'))
    return hook
  }

  it('replays persisted entries and meta, and skips live stats', async () => {
    const { result } = await archived(json(200, { entries: [{ id: 'a', type: 'message' }], total: 5, hasMore: true, startedAt: '2026-01-01' }))
    await waitFor(() => expect(result.current.archivedMeta).toEqual({ total: 5, hasMore: true, startedAt: '2026-01-01' }))
    expect(result.current.filteredEntries).toHaveLength(1)
    expect(result.current.isArchived).toBe(true)
    expect(result.current.podGone).toBeNull()
    expect(mFetch.mock.calls.at(-1)![0]).toBe('/api/fleet/galahad/session?type=session&id=s%201&pod=pod-a&limit=300')
    expect(mFetch.mock.calls.at(-1)![1]).toMatchObject({ timeoutMs: SESSION_TIMEOUT_MS })
    expect(calls('type=stats')).toHaveLength(0)
  })

  it('falls back to defaults when the archive body lacks fields', async () => {
    const { result } = await archived(json(200, {}))
    await waitFor(() => expect(result.current.archivedMeta).toEqual({ total: 0, hasMore: false, startedAt: null }))
    expect(result.current.filteredEntries).toEqual([])
  })

  it('shows pod gone and clears entries', async () => {
    const { result } = await archived(json(410, { podGone: true, pod: 'pod-a' }))
    await waitFor(() => expect(result.current.podGone).toBe('pod-a'))
    expect(result.current.filteredEntries).toEqual([])
    expect(result.current.archivedMeta).toBeNull()
    expect(result.current.error).toBeNull()
  })

  it('reports a server error and clears entries', async () => {
    const { result } = await archived(json(502, {}))
    await waitFor(() => expect(result.current.error).toBe('Session data is temporarily unavailable. Try again shortly.'))
    expect(result.current.filteredEntries).toEqual([])
    expect(result.current.archivedMeta).toBeNull()
    expect(result.current.podGone).toBeNull()
  })

  it('a 404 archive is quiet', async () => {
    const { result } = await archived(json(404, {}))
    await waitFor(() => expect(result.current.loading).toBe(false))
    await waitFor(() => expect(mFetch).toHaveBeenCalled())
    expect(result.current.error).toBeNull()
    expect(result.current.filteredEntries).toEqual([])
  })
})
