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
vi.mock('../../hooks/useWebSocket', () => ({
  useWebSocket: () => ({
    connected: true, events: [], send: () => true,
    subscribeTopic: (_topic: string, fn: TopicListener) => { listeners.add(fn); return () => { listeners.delete(fn) } },
  }),
}))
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
})
