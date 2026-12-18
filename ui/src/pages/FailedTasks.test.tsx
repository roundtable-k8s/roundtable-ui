import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { FailedTasksPage } from './FailedTasks'
import type { DeadLetter } from '../lib/deadLetters'

const apiGet = vi.fn()
const apiPost = vi.fn()
vi.mock('../lib/api', () => ({
  apiGet: (...a: unknown[]) => apiGet(...a),
  apiPost: (...a: unknown[]) => apiPost(...a),
}))

function dl(over: Partial<DeadLetter>): DeadLetter {
  return { taskId: 't1', knight: 'galahad', state: 'open', reason: 'timeout', attempt: 1, updatedAt: '2026-11-24T10:00:00Z', ...over }
}

const letters = [
  dl({ taskId: 't1', table: 'fleet-a', error: 'deadline exceeded' }),
  dl({ taskId: 't2', table: 'dev', knight: 'rt-ui', reason: 'no-consumer', error: 'nobody home' }),
]

function UrlProbe() {
  return <span data-testid="url-search">{useLocation().search}</span>
}

function renderPage(url = '/failed') {
  return render(<MemoryRouter initialEntries={[url]}><UrlProbe /><FailedTasksPage /></MemoryRouter>)
}

beforeEach(() => {
  apiGet.mockReset()
  apiPost.mockReset()
  apiGet.mockResolvedValue({ deadLetters: letters })
})

describe('FailedTasksPage', () => {
  it('keeps the state filter in the URL', async () => {
    renderPage('/failed?state=open')
    expect(await screen.findAllByTestId('dead-letter-row')).toHaveLength(2)
    expect(apiGet).toHaveBeenCalledWith('/api/dead-letters?state=open', expect.anything())
    expect(screen.getByLabelText('State')).toHaveValue('open')
    await userEvent.selectOptions(screen.getByLabelText('State'), 'resolved')
    expect(screen.getByTestId('url-search')).toHaveTextContent('?state=resolved')
    await userEvent.selectOptions(screen.getByLabelText('State'), 'all')
    expect(screen.getByTestId('url-search').textContent).toBe('')
  })

  it('falls back to all states for an unknown state in the URL', async () => {
    renderPage('/failed?state=bogus')
    expect(await screen.findAllByTestId('dead-letter-row')).toHaveLength(2)
    expect(screen.getByLabelText('State')).toHaveValue('all')
  })

  it('lists the dead letters', async () => {
    renderPage()
    expect(await screen.findAllByTestId('dead-letter-row')).toHaveLength(2)
    expect(apiGet).toHaveBeenCalledWith('/api/dead-letters', expect.anything())
    expect(screen.getByText('2 failed tasks')).toBeInTheDocument()
    expect(screen.getByText('deadline exceeded')).toBeInTheDocument()
  })

  it('shows the empty state when there are none', async () => {
    apiGet.mockResolvedValue({})
    renderPage()
    expect(await screen.findByText('No failed or lost tasks')).toBeInTheDocument()
  })

  it('shows the load error', async () => {
    apiGet.mockRejectedValue(new Error('gateway unreachable'))
    renderPage()
    expect(await screen.findByText(/gateway unreachable/)).toBeInTheDocument()
  })

  it('narrows to the ?table= filter', async () => {
    renderPage('/failed?table=dev')
    const rows = await screen.findAllByTestId('dead-letter-row')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('rt-ui')
    expect(screen.getByText('1 failed task')).toBeInTheDocument()
  })

  it('applies a ?table= switch made while a slow response is in flight', async () => {
    let resolveSlow!: (v: unknown) => void
    apiGet.mockImplementationOnce(() => new Promise((r) => { resolveSlow = r }))
    function Switch() {
      const navigate = useNavigate()
      return <button onClick={() => navigate('/failed?table=dev')}>switch-table</button>
    }
    render(<MemoryRouter initialEntries={['/failed?table=fleet-a']}><Switch /><FailedTasksPage /></MemoryRouter>)
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1))
    await userEvent.click(screen.getByText('switch-table'))
    await act(async () => { resolveSlow({ deadLetters: letters }) })
    const rows = await screen.findAllByTestId('dead-letter-row')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('rt-ui')
    expect(screen.queryByText('deadline exceeded')).not.toBeInTheDocument()
    expect(apiGet).toHaveBeenCalledTimes(1)
  })

  it('filters by knight', async () => {
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    await userEvent.selectOptions(screen.getByLabelText('Knight'), 'rt-ui')
    const rows = screen.getAllByTestId('dead-letter-row')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('nobody home')
  })

  it('retry posts to the gateway and reloads the list', async () => {
    apiPost.mockResolvedValue({ taskId: 'retry-t1', retryOf: 't1', attempt: 2, knight: 'galahad' })
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    expect(apiGet).toHaveBeenCalledTimes(1)

    await userEvent.click(screen.getAllByRole('button', { name: /^Retry$/ })[0])
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/dead-letters/t1/retry', { force: false, table: 'fleet-a' }))
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('Retried as retry-t1')).toBeInTheDocument()
  })

  it('shows a retry failure and does not reload', async () => {
    apiPost.mockRejectedValue(new Error('already retried'))
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    await userEvent.click(screen.getAllByRole('button', { name: /^Retry$/ })[0])
    expect(await screen.findByText(/Retry failed: already retried/)).toBeInTheDocument()
    expect(apiGet).toHaveBeenCalledTimes(1)
  })

  it('ignores a slow response that a newer request superseded', async () => {
    let resolveA!: (v: unknown) => void
    apiGet.mockImplementationOnce(() => new Promise((r) => { resolveA = r }))
    apiGet.mockResolvedValueOnce({ deadLetters: letters })
    renderPage('/failed?table=fleet-a')
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1))
    // a refresh while the first request runs starts a new request once it ends (the polled
    // store does not reuse a request that may predate the refresh); the newer answer wins
    await userEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await act(async () => { resolveA({ deadLetters: [dl({ taskId: 'old', table: 'fleet-a', knight: 'stale-knight' })] }) })
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByText('stale-knight')).not.toBeInTheDocument())
    const rows = await screen.findAllByTestId('dead-letter-row')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('galahad')
  })

  it('shows the cap note when total exceeds the list', async () => {
    apiGet.mockResolvedValue({ deadLetters: letters, total: 250 })
    renderPage()
    expect(await screen.findByTestId('dead-letters-cap')).toHaveTextContent('Showing the newest 2 of 250')
  })

  it('shows the cap note for a full list without a total', async () => {
    apiGet.mockResolvedValue({ deadLetters: Array.from({ length: 100 }, (_, i) => dl({ taskId: `t${i}` })) })
    renderPage()
    expect(await screen.findByTestId('dead-letters-cap')).toHaveTextContent('Showing the newest 100')
    expect(screen.getByText('100+ failed tasks')).toBeInTheDocument()
  })

  it('shows no cap note when everything is listed', async () => {
    apiGet.mockResolvedValue({ deadLetters: letters, total: 2 })
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    expect(screen.queryByTestId('dead-letters-cap')).not.toBeInTheDocument()
  })

  it('keeps the rows when a refresh fails and clears the error on success', async () => {
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    apiGet.mockRejectedValueOnce(new Error('gateway down'))
    await userEvent.click(screen.getByRole('button', { name: /refresh/i }))
    expect(await screen.findByText(/gateway down/)).toBeInTheDocument()
    expect(screen.getAllByTestId('dead-letter-row')).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => expect(screen.queryByText(/gateway down/)).not.toBeInTheDocument())
  })

  it('the state select passes ?state= to the gateway', async () => {
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    await userEvent.selectOptions(screen.getByLabelText('State'), 'open')
    await waitFor(() => expect(apiGet).toHaveBeenLastCalledWith('/api/dead-letters?state=open', expect.anything()))
  })

  it('marks the rows stale while a response for another state is pending', async () => {
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    const box = screen.getByTestId('dead-letters-rows')
    expect(box).toHaveAttribute('aria-busy', 'false')
    let resolveOpen!: (v: unknown) => void
    apiGet.mockImplementationOnce(() => new Promise((r) => { resolveOpen = r }))
    await userEvent.selectOptions(screen.getByLabelText('State'), 'open')
    await waitFor(() => expect(box).toHaveAttribute('aria-busy', 'true'))
    expect(box.className).toContain('opacity-50')
    await act(async () => { resolveOpen({ deadLetters: letters }) })
    expect(box).toHaveAttribute('aria-busy', 'false')
    expect(box.className).not.toContain('opacity-50')
  })

  it('labels the rows of the previous state when a state switch fails', async () => {
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    apiGet.mockRejectedValueOnce(new Error('gateway down'))
    await userEvent.selectOptions(screen.getByLabelText('State'), 'open')
    expect(await screen.findByTestId('dead-letters-stale')).toHaveTextContent('Showing all states from the last successful load')
    expect(screen.getByTestId('dead-letters-rows')).toHaveClass('opacity-50')
  })
})

describe('FailedTasksPage detail loaders and forced retry', () => {
  it('loads the row detail from the entry URL, not the list URL', async () => {
    apiGet.mockImplementation((url: string) => Promise.resolve(
      url.startsWith('/api/dead-letters/') ? dl({ taskId: 't1', table: 'fleet-a', task: { task: 'the payload' } } as Partial<DeadLetter>) : { deadLetters: letters }))
    renderPage()
    const rows = await screen.findAllByTestId('dead-letter-row')
    await userEvent.click(rows[0])
    expect(await screen.findByText('the payload')).toBeInTheDocument()
    expect(apiGet).toHaveBeenCalledWith('/api/dead-letters/t1?table=fleet-a')
  })

  it('follows retryOf through the entry loader with the table and an abort signal', async () => {
    const withRetryOf = [dl({ taskId: 't3', table: 'fleet-a', retryOf: 't2', attempt: 3 })]
    apiGet.mockImplementation((url: string) => {
      if (url === '/api/dead-letters/t2?table=fleet-a') return Promise.resolve(dl({ taskId: 't2', table: 'fleet-a', attempt: 2, reason: 'earlier-reason' }))
      if (url.startsWith('/api/dead-letters/')) return Promise.resolve(withRetryOf[0])
      return Promise.resolve({ deadLetters: withRetryOf })
    })
    renderPage()
    await userEvent.click((await screen.findAllByTestId('dead-letter-row'))[0])
    const earlier = await screen.findByTestId('earlier-attempts')
    expect(earlier).toHaveTextContent('Attempt 2:')
    expect(earlier).toHaveTextContent('earlier-reason')
    expect(apiGet).toHaveBeenCalledWith('/api/dead-letters/t2?table=fleet-a', { signal: expect.any(AbortSignal) })
  })

  it('retries a chain step outside the chain with force: true after confirming', async () => {
    const chainStep = [dl({ taskId: 'c1', table: 'fleet-a', chainName: 'pr-pipeline', stepName: 'build' })]
    apiGet.mockResolvedValue({ deadLetters: chainStep })
    apiPost.mockResolvedValue({ taskId: 'retry-c1', retryOf: 'c1', attempt: 2, knight: 'galahad' })
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    await userEvent.click(screen.getByRole('button', { name: 'Retry outside the chain' }))
    expect(apiPost).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retry outside the chain' }))
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/dead-letters/c1/retry', { force: true, table: 'fleet-a' }))
    expect(await screen.findByText('Retried as retry-c1')).toBeInTheDocument()
  })
})

describe('FailedTasksPage behaviour behind the mutants', () => {
  const refreshButton = () => screen.getByRole('button', { name: /refresh/i })

  it('lists the state options with their labels and values', async () => {
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    const options = within(screen.getByLabelText('State')).getAllByRole('option')
    expect(options.map((o) => [o.getAttribute('value'), o.textContent])).toEqual([
      ['all', 'All states'], ['open', 'open'], ['retried', 'retried'], ['resolved', 'resolved'],
    ])
  })

  it('shows a zero count for an empty list', async () => {
    apiGet.mockResolvedValue({ deadLetters: [] })
    renderPage()
    expect(await screen.findByText('No failed or lost tasks')).toBeInTheDocument()
    expect(screen.getByText('0 failed tasks')).toBeInTheDocument()
  })

  it('shows no count while the first load is pending', async () => {
    apiGet.mockImplementation(() => new Promise(() => {}))
    renderPage()
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1))
    expect(screen.queryByText(/failed task/)).not.toBeInTheDocument()
  })

  it('shows no count when the first load fails', async () => {
    apiGet.mockRejectedValue(new Error('gateway unreachable'))
    renderPage()
    expect(await screen.findByText(/gateway unreachable/)).toBeInTheDocument()
    expect(screen.queryByText(/failed task/)).not.toBeInTheDocument()
  })

  it('keeps the count when a refresh fails', async () => {
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    apiGet.mockRejectedValueOnce(new Error('gateway down'))
    await userEvent.click(refreshButton())
    expect(await screen.findByText(/gateway down/)).toBeInTheDocument()
    expect(screen.getByText('2 failed tasks')).toBeInTheDocument()
  })

  it('shows the full cap note for a full list without a total', async () => {
    apiGet.mockResolvedValue({ deadLetters: Array.from({ length: 100 }, (_, i) => dl({ taskId: `t${i}` })) })
    renderPage()
    expect(await screen.findByTestId('dead-letters-cap')).toHaveTextContent(
      'Showing the newest 100 (the list is capped, there may be more). Narrow with the state filter to see the rest.')
  })

  it('shows no cap note for a short list without a total', async () => {
    apiGet.mockResolvedValue({ deadLetters: letters })
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    expect(screen.queryByTestId('dead-letters-cap')).not.toBeInTheDocument()
  })

  it('shows the refresh spinner only while a refresh is pending', async () => {
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    expect(refreshButton().querySelector('.animate-spin')).toBeNull()
    let resolveRefresh!: (v: unknown) => void
    apiGet.mockImplementationOnce(() => new Promise((r) => { resolveRefresh = r }))
    await userEvent.click(refreshButton())
    await waitFor(() => expect(refreshButton().querySelector('.animate-spin')).not.toBeNull())
    await act(async () => { resolveRefresh({ deadLetters: letters }) })
    await waitFor(() => expect(refreshButton().querySelector('.animate-spin')).toBeNull())
  })

  it('does not mark rows stale during a same-state refresh', async () => {
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    const box = screen.getByTestId('dead-letters-rows')
    apiGet.mockImplementationOnce(() => new Promise(() => {}))
    await userEvent.click(refreshButton())
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
    expect(box).toHaveAttribute('aria-busy', 'false')
    expect(box.className).not.toContain('opacity-50')
    expect(screen.queryByTestId('dead-letters-stale')).not.toBeInTheDocument()
  })

  it('does not label the rows stale when a same-state refresh fails', async () => {
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    apiGet.mockRejectedValueOnce(new Error('gateway down'))
    await userEvent.click(refreshButton())
    expect(await screen.findByText(/gateway down/)).toBeInTheDocument()
    expect(screen.queryByTestId('dead-letters-stale')).not.toBeInTheDocument()
    expect(screen.getByTestId('dead-letters-rows')).toHaveAttribute('aria-busy', 'false')
  })

  it('does not dim or label the rows after a successful state switch', async () => {
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    apiGet.mockResolvedValueOnce({ deadLetters: [dl({ taskId: 'o1', error: 'open-only-error', state: 'open' })] })
    await userEvent.selectOptions(screen.getByLabelText('State'), 'open')
    expect(await screen.findByText('open-only-error')).toBeInTheDocument()
    expect(screen.queryByTestId('dead-letters-stale')).not.toBeInTheDocument()
    expect(screen.getByTestId('dead-letters-rows')).toHaveAttribute('aria-busy', 'false')
  })

  it('dims the rows but does not label them while a state switch is pending', async () => {
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    apiGet.mockImplementationOnce(() => new Promise(() => {}))
    await userEvent.selectOptions(screen.getByLabelText('State'), 'open')
    await waitFor(() => expect(screen.getByTestId('dead-letters-rows')).toHaveAttribute('aria-busy', 'true'))
    expect(screen.queryByTestId('dead-letters-stale')).not.toBeInTheDocument()
  })

  it('shows the rows of the last loaded state, not the first, after a failed switch', async () => {
    apiGet.mockImplementation((url: string) => Promise.resolve(url.includes('state=open')
      ? { deadLetters: [dl({ taskId: 'o1', error: 'open-only-error', state: 'open' })] }
      : { deadLetters: letters }))
    renderPage()
    await screen.findAllByTestId('dead-letter-row')
    await userEvent.selectOptions(screen.getByLabelText('State'), 'open')
    expect(await screen.findByText('open-only-error')).toBeInTheDocument()
    apiGet.mockRejectedValueOnce(new Error('gateway down'))
    await userEvent.selectOptions(screen.getByLabelText('State'), 'resolved')
    expect(await screen.findByTestId('dead-letters-stale')).toHaveTextContent('Showing open from the last successful load')
    expect(screen.getByText('open-only-error')).toBeInTheDocument()
    expect(screen.queryByText('deadline exceeded')).not.toBeInTheDocument()
  })
})

describe('FailedTasksPage first load and total edge cases', () => {
  it('does not dim the rows after a failed first load in the all-states view', async () => {
    apiGet.mockRejectedValue(new Error('gateway unreachable'))
    renderPage()
    expect(await screen.findByText(/gateway unreachable/)).toBeInTheDocument()
    expect(screen.getByTestId('dead-letters-rows')).toHaveAttribute('aria-busy', 'false')
  })

  it('shows no cap note when the total equals a full list', async () => {
    apiGet.mockResolvedValue({ deadLetters: Array.from({ length: 100 }, (_, i) => dl({ taskId: `t${i}` })), total: 100 })
    renderPage()
    expect(await screen.findByText('100 failed tasks')).toBeInTheDocument()
    expect(screen.queryByTestId('dead-letters-cap')).not.toBeInTheDocument()
  })
})
