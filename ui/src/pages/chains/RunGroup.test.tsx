import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, act, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { RunGroup } from './RunGroup'
import { GROUP_PAGE_SIZE } from './urls'
import { apiGet } from '../../lib/api'
import { prPipelineChain } from '../../test/fixtures/chains'
import type { Chain, ChainRunGroup } from '../../lib/types'
import type { TopicListener } from '../../hooks/useWebSocket'

// Branches Chains.test.tsx leaves unasserted: the deleted-template note, the
// loading and error states of the run list, no "Load more" once every run is
// loaded, live updates of another template or before the first page, and the
// reload on refresh keeping the number of loaded runs.

vi.mock('../../lib/api', () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiFetch: vi.fn() }))
const mockApiGet = vi.mocked(apiGet)

const listeners = new Set<TopicListener>()
vi.mock('../../hooks/useWebSocket', () => {
  // One subscribeTopic for every render, as the real hook's is stable.
  const subscribeTopic = (_topic: string, fn: TopicListener) => { listeners.add(fn); return () => { listeners.delete(fn) } }
  return { useWebSocket: () => ({ connected: true, events: [], send: () => true, subscribeTopic }) }
})
const emit = (chain: Partial<Chain>, op = 'upsert') =>
  act(() => listeners.forEach(fn => fn(chain, { type: 'chain', op, data: chain })))

const copy = (i: number, template = 'pr-pipeline'): Chain => ({
  ...prPipelineChain(), name: `${template}-run-${i}`, runTemplate: template, phase: 'Succeeded',
  startTime: new Date(Date.now() - (100 + i) * 1000).toISOString(),
})
const group = (over: Partial<ChainRunGroup> = {}): ChainRunGroup => ({
  template: 'pr-pipeline', runs: 2, templateExists: true, phases: { Succeeded: 2 }, ...over,
})

function renderGroup(g: ChainRunGroup, refreshToken = 0) {
  const ui = (token: number) => (
    <MemoryRouter><RunGroup group={g} focusChain="" focusDetail={null} refreshToken={token} /></MemoryRouter>
  )
  const r = render(ui(refreshToken))
  return { ...r, refresh: (token: number) => r.rerender(ui(token)) }
}
const header = () => screen.getByRole('button', { name: /^pr-pipeline: / })
const region = () => screen.getByRole('region', { name: 'runs of pr-pipeline' })
const runNames = () => within(region()).queryAllByText(/^pr-pipeline-run-\d+$/).map(e => e.textContent)

beforeEach(() => {
  listeners.clear()
  mockApiGet.mockReset()
  mockApiGet.mockResolvedValue([copy(0), copy(1)])
})

describe('RunGroup', () => {
  it('notes a deleted template', () => {
    const { unmount } = renderGroup(group({ templateExists: false }))
    expect(header()).toHaveTextContent('(template deleted)')
    unmount()
    renderGroup(group())
    expect(header()).not.toHaveTextContent('(template deleted)')
  })

  it('says it is loading until the first page arrives', async () => {
    let resolve!: (v: Chain[]) => void
    mockApiGet.mockReturnValue(new Promise(r => { resolve = r }))
    renderGroup(group())
    await userEvent.click(header())
    expect(within(region()).getByText('Loading runs…')).toBeInTheDocument()
    await act(async () => resolve([copy(0)]))
    expect(within(region()).queryByText('Loading runs…')).toBeNull()
    expect(runNames()).toEqual(['pr-pipeline-run-0'])
  })

  it('shows why the runs could not be loaded, with no loading note or Load more', async () => {
    mockApiGet.mockRejectedValue(new Error('gateway down'))
    renderGroup(group({ runs: 50 }))
    await userEvent.click(header())
    expect(await within(region()).findByText('Failed to load runs: gateway down')).toBeInTheDocument()
    expect(within(region()).queryByText('Loading runs…')).toBeNull()
    expect(within(region()).queryByRole('button', { name: /Load more/ })).toBeNull()
  })

  it('offers no Load more once every run is loaded', async () => {
    renderGroup(group())
    await userEvent.click(header())
    await within(region()).findByText('pr-pipeline-run-1')
    expect(within(region()).queryByRole('button', { name: /Load more/ })).toBeNull()
  })

  it('ignores live runs of another template and updates that arrive before the first page', async () => {
    renderGroup(group())
    emit(copy(9))
    await userEvent.click(header())
    await within(region()).findByText('pr-pipeline-run-1')
    expect(runNames()).toEqual(['pr-pipeline-run-0', 'pr-pipeline-run-1'])

    emit(copy(5, 'other'))
    expect(within(region()).queryByText('other-run-5')).toBeNull()
    emit({ ...copy(7), startTime: new Date().toISOString() })
    expect(runNames()).toEqual(['pr-pipeline-run-7', 'pr-pipeline-run-0', 'pr-pipeline-run-1'])
  })

  it('reloads from the newest run on refresh, keeping as many runs as are loaded', async () => {
    const total = GROUP_PAGE_SIZE + 5
    const copies = Array.from({ length: total }, (_, i) => copy(i))
    mockApiGet.mockImplementation((url: string) => {
      const m = url.match(/offset=(\d+)&limit=(\d+)$/)!
      return Promise.resolve(copies.slice(Number(m[1]), Number(m[1]) + Number(m[2])))
    })
    const { refresh } = renderGroup(group({ runs: total }))
    await userEvent.click(header())
    await userEvent.click(await within(region()).findByRole('button', { name: 'Load more (5 more)' }))
    await within(region()).findByText(`pr-pipeline-run-${total - 1}`)
    const calls = () => mockApiGet.mock.calls.map(c => c[0])
    expect(calls()).toEqual([
      `/api/chains?template=pr-pipeline&offset=0&limit=${GROUP_PAGE_SIZE}`,
      `/api/chains?template=pr-pipeline&offset=${GROUP_PAGE_SIZE}&limit=${GROUP_PAGE_SIZE}`,
    ])
    refresh(1)
    await waitFor(() => expect(calls()).toHaveLength(3))
    expect(calls()[2]).toBe(`/api/chains?template=pr-pipeline&offset=0&limit=${total}`)
    await waitFor(() => expect(runNames()).toHaveLength(total))
  }, 20_000)

  it('opens when it becomes the focused template after it was mounted closed', async () => {
    const view = (focus: Chain | null) => (
      <MemoryRouter><RunGroup group={group()} focusChain="" focusDetail={focus} refreshToken={0} /></MemoryRouter>
    )
    const { rerender } = render(view(null))
    expect(header()).toHaveAttribute('aria-expanded', 'false')
    expect(mockApiGet).not.toHaveBeenCalled()
    rerender(view(copy(0)))
    expect(header()).toHaveAttribute('aria-expanded', 'true')
    await within(region()).findByText('pr-pipeline-run-1')
    expect(runNames()).toEqual(['pr-pipeline-run-0', 'pr-pipeline-run-1'])
  })

  it('shows a focused run once, at the top, only when it is not loaded yet', async () => {
    const view = (focus: Chain) => (
      <MemoryRouter><RunGroup group={group()} focusChain="" focusDetail={focus} refreshToken={0} /></MemoryRouter>
    )
    const { unmount } = render(view(copy(0)))
    await within(region()).findByText('pr-pipeline-run-1')
    expect(runNames()).toEqual(['pr-pipeline-run-0', 'pr-pipeline-run-1'])
    unmount()

    render(view(copy(9)))
    await within(region()).findByText('pr-pipeline-run-1')
    expect(runNames()).toEqual(['pr-pipeline-run-9', 'pr-pipeline-run-0', 'pr-pipeline-run-1'])
  })

  it('does not show a focused run of another template in this group', async () => {
    render(<MemoryRouter><RunGroup group={group()} focusChain="" focusDetail={copy(9, 'other')} refreshToken={0} /></MemoryRouter>)
    await userEvent.click(header())
    await within(region()).findByText('pr-pipeline-run-1')
    expect(within(region()).queryByText('other-run-9')).toBeNull()
    expect(runNames()).toEqual(['pr-pipeline-run-0', 'pr-pipeline-run-1'])
  })

  it('shows a focused run while the first page is loading, and then no loading note', async () => {
    mockApiGet.mockReturnValue(new Promise(() => {}))
    const focus = copy(9)
    render(<MemoryRouter><RunGroup group={group()} focusChain="" focusDetail={focus} refreshToken={0} /></MemoryRouter>)
    await within(region()).findByText('pr-pipeline-run-9')
    expect(within(region()).queryByText('Loading runs…')).toBeNull()
  })

  it('ignores live updates while the first page is loading and ones it cannot read', async () => {
    const page = deferred<Chain[]>()
    mockApiGet.mockReturnValueOnce(page.promise)
    renderGroup(group())
    await userEvent.click(header())
    emit(copy(9))
    expect(within(region()).getByText('Loading runs…')).toBeInTheDocument()
    expect(runNames()).toEqual([])
    await act(async () => page.resolve([copy(0), copy(1)]))
    expect(runNames()).toEqual(['pr-pipeline-run-0', 'pr-pipeline-run-1'])
    act(() => listeners.forEach(fn => fn(null, { type: 'chain', op: 'upsert', data: null })))
    expect(runNames()).toEqual(['pr-pipeline-run-0', 'pr-pipeline-run-1'])
  })

  it('keeps a stale page from an aborted load from replacing the newer one', async () => {
    const first = deferred<Chain[]>()
    const second = deferred<Chain[]>()
    mockApiGet.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { refresh } = renderGroup(group())
    await userEvent.click(header())
    refresh(1)
    await act(async () => second.resolve([copy(5)]))
    await act(async () => first.resolve([copy(0)]))
    expect(runNames()).toEqual(['pr-pipeline-run-5'])
  })

  it('aborts the pending load when the group unmounts', async () => {
    mockApiGet.mockReturnValueOnce(new Promise(() => {}))
    const { unmount } = renderGroup(group())
    await userEvent.click(header())
    const signal = (mockApiGet.mock.calls[0][1] as unknown as { signal: AbortSignal }).signal
    expect(signal.aborted).toBe(false)
    unmount()
    expect(signal.aborted).toBe(true)
  })

  it('keeps Load more disabled and labelled Loading while a page is in flight', async () => {
    mockApiGet.mockResolvedValueOnce([copy(0), copy(1)])
    renderGroup(group({ runs: 50 }))
    await userEvent.click(header())
    await within(region()).findByText('pr-pipeline-run-1')
    const next = deferred<Chain[]>()
    mockApiGet.mockReturnValueOnce(next.promise)
    await userEvent.click(within(region()).getByRole('button', { name: 'Load more (48 more)' }))
    const pending = within(region()).getByRole('button', { name: 'Loading…' })
    expect(pending).toBeDisabled()
    await act(async () => next.resolve([copy(2)]))
    expect(within(region()).getByRole('button', { name: 'Load more (47 more)' })).toBeEnabled()
  })

  it('keeps Load more disabled while a refresh replaces an unfinished page', async () => {
    mockApiGet.mockResolvedValueOnce([copy(0), copy(1)])
    const { refresh } = renderGroup(group({ runs: 50 }))
    await userEvent.click(header())
    await within(region()).findByText('pr-pipeline-run-1')
    const more = deferred<Chain[]>()
    mockApiGet.mockReturnValueOnce(more.promise)
    await userEvent.click(within(region()).getByRole('button', { name: 'Load more (48 more)' }))
    const refreshed = deferred<Chain[]>()
    mockApiGet.mockReturnValueOnce(refreshed.promise)
    refresh(1)
    await act(async () => more.resolve([copy(2)]))
    expect(within(region()).getByRole('button', { name: 'Loading…' })).toBeDisabled()
    await act(async () => refreshed.resolve([copy(0), copy(1)]))
  })

  it('replaces the loaded runs with the newest page on refresh', async () => {
    const { refresh } = renderGroup(group())
    await userEvent.click(header())
    await within(region()).findByText('pr-pipeline-run-1')
    mockApiGet.mockResolvedValueOnce([copy(5), copy(0)])
    refresh(1)
    await waitFor(() => expect(runNames()).toEqual(['pr-pipeline-run-5', 'pr-pipeline-run-0']))
  })

  it('keeps the page of a Load more that returns nothing, and shows an empty first page as no runs', async () => {
    mockApiGet.mockResolvedValueOnce(undefined as never)
    renderGroup(group({ runs: 1 }))
    await userEvent.click(header())
    // No run was loaded, so one is still to come: the count is what shows it.
    expect(await within(region()).findByRole('button', { name: 'Load more (1 more)' })).toBeEnabled()
    expect(runNames()).toEqual([])
  })

  it('keeps the loaded runs when Load more returns no page', async () => {
    mockApiGet.mockResolvedValueOnce([copy(0), copy(1)])
    renderGroup(group({ runs: 4 }))
    await userEvent.click(header())
    await within(region()).findByText('pr-pipeline-run-1')
    mockApiGet.mockResolvedValueOnce(undefined as never)
    await userEvent.click(within(region()).getByRole('button', { name: 'Load more (2 more)' }))
    await waitFor(() => expect(within(region()).getByRole('button', { name: 'Load more (2 more)' })).toBeEnabled())
    expect(runNames()).toEqual(['pr-pipeline-run-0', 'pr-pipeline-run-1'])
  })

  it('does not show an error for an aborted load', async () => {
    mockApiGet.mockImplementationOnce(((_url: string, o: { signal: AbortSignal }) => new Promise((_res, rej) => {
      o.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    })) as unknown as typeof apiGet)
    const { refresh } = renderGroup(group())
    await userEvent.click(header())
    refresh(1)
    await waitFor(() => expect(runNames()).toEqual(['pr-pipeline-run-0', 'pr-pipeline-run-1']))
    expect(within(region()).queryByText(/Failed to load runs/)).toBeNull()
  })

  it('falls back to a generic message for a failure that is not an Error', async () => {
    mockApiGet.mockRejectedValueOnce(undefined)
    renderGroup(group())
    await userEvent.click(header())
    expect(await within(region()).findByText('Failed to load runs: Failed to load runs')).toBeInTheDocument()
  })

  it('clears the error once a later load succeeds', async () => {
    mockApiGet.mockRejectedValueOnce(new Error('gateway down'))
    const { refresh } = renderGroup(group())
    await userEvent.click(header())
    expect(await within(region()).findByText('Failed to load runs: gateway down')).toBeInTheDocument()
    refresh(1)
    await waitFor(() => expect(runNames()).toEqual(['pr-pipeline-run-0', 'pr-pipeline-run-1']))
    expect(within(region()).queryByText(/Failed to load runs/)).toBeNull()
  })

  it('loads the newest copies of the template it now shows, and live updates of that template', async () => {
    mockApiGet.mockImplementation((url: string) => Promise.resolve(url.includes('template=other') ? [copy(3, 'other')] : [copy(0), copy(1)]))
    const view = (g: ChainRunGroup) => (
      <MemoryRouter><RunGroup group={g} focusChain="" focusDetail={null} refreshToken={0} /></MemoryRouter>
    )
    const { rerender } = render(view(group()))
    await userEvent.click(header())
    await within(region()).findByText('pr-pipeline-run-1')
    rerender(view(group({ template: 'other' })))
    const other = screen.getByRole('region', { name: 'runs of other' })
    await within(other).findByText('other-run-3')
    expect(mockApiGet).toHaveBeenLastCalledWith('/api/chains?template=other&offset=0&limit=20', expect.anything())
    emit(copy(4, 'other'))
    expect(await within(other).findByText('other-run-4')).toBeInTheDocument()
  })
})

function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}
