import { describe, it, expect, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { DeadLettersView } from './DeadLettersView'
import { ApiError, apiGet } from '../lib/api'
import { resetPolledStore } from '../lib/polledStore'
import type { DeadLetter, RetryResult } from '../lib/deadLetters'

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  apiGet: vi.fn(() => Promise.resolve({})),
}))

const lost: DeadLetter = {
  taskId: 't1', knight: 'galahad', state: 'open', reason: 'lost', attempt: 1,
  updatedAt: '2026-11-24T10:00:00Z', error: 'delivered 5 times', task: { task: 'scan it' },
}
const chain: DeadLetter = { ...lost, taskId: 't2', knight: 'rt-ui', reason: 'failed', chainName: 'pipe', stepName: 'build', error: 'boom' }
const resolved: DeadLetter = { ...lost, taskId: 't3', state: 'resolved' }
const result: RetryResult = { taskId: 't1-r2', retryOf: 't1', attempt: 2, knight: 'galahad' }

/** Loader for GET /api/dead-letters/{taskId}: known ids resolve, others 404. */
function loaderFrom(map: Record<string, DeadLetter>) {
  return vi.fn((taskId: string) => (map[taskId]
    ? Promise.resolve(map[taskId])
    : Promise.reject(new ApiError(404, 'not found'))))
}

function setup(entries: DeadLetter[], onRetry = vi.fn().mockResolvedValue(result), onLoadEntry = loaderFrom({})) {
  const onLoadDetail = vi.fn((e: DeadLetter) => Promise.resolve(e))
  render(<MemoryRouter><DeadLettersView entries={entries} onRetry={onRetry} onLoadDetail={onLoadDetail} onLoadEntry={onLoadEntry} /></MemoryRouter>)
  return { onRetry, onLoadDetail, onLoadEntry }
}

describe('DeadLettersView', () => {
  it('keeps the rows visible under an error', () => {
    render(<MemoryRouter><DeadLettersView entries={[lost]} error="refresh failed" onRetry={vi.fn()} onLoadDetail={vi.fn()} onLoadEntry={vi.fn()} /></MemoryRouter>)
    expect(screen.getByText('refresh failed')).toBeInTheDocument()
    expect(screen.getAllByTestId('dead-letter-row')).toHaveLength(1)
  })

  it('shows an empty state', () => {
    setup([])
    expect(screen.getByText('No failed or lost tasks')).toBeInTheDocument()
  })

  it('lists entries and filters by knight and reason', async () => {
    setup([lost, chain])
    expect(screen.getAllByTestId('dead-letter-row')).toHaveLength(2)
    await userEvent.selectOptions(screen.getByLabelText('Knight'), 'rt-ui')
    expect(screen.getAllByTestId('dead-letter-row')).toHaveLength(1)
    await userEvent.selectOptions(screen.getByLabelText('Knight'), '')
    await userEvent.selectOptions(screen.getByLabelText('Reason'), 'lost')
    expect(screen.getAllByTestId('dead-letter-row')[0].textContent).toContain('galahad')
  })

  it('retries an open entry once, disabled while pending, then links the new task', async () => {
    let resolve!: (r: RetryResult) => void
    const onRetry = vi.fn(() => new Promise<RetryResult>((r) => { resolve = r }))
    setup([lost], onRetry)
    const btn = screen.getByRole('button', { name: /Retry/ })
    await userEvent.click(btn)
    expect(btn).toBeDisabled()
    await userEvent.click(btn)
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onRetry).toHaveBeenCalledWith(lost, false)
    resolve(result)
    const link = await screen.findByRole('link', { name: /t1-r2/ })
    expect(link).toHaveAttribute('href', '/live?task=t1-r2')
  })

  it('closes the retry confirmation on Escape without retrying', async () => {
    const { onRetry } = setup([chain])
    await userEvent.click(screen.getByRole('button', { name: 'Retry outside the chain' }))
    expect(screen.getByRole('dialog', { name: 'Retry outside the chain?' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onRetry).not.toHaveBeenCalled()
  })

  it('asks for confirmation before retrying a chain step outside the chain, with force', async () => {
    const { onRetry } = setup([chain])
    await userEvent.click(screen.getByRole('button', { name: 'Retry outside the chain' }))
    expect(onRetry).not.toHaveBeenCalled()
    const dialog = screen.getByText('Retry outside the chain?').closest('div')!.parentElement!
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retry outside the chain' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onRetry).toHaveBeenCalledWith(chain, true)
  })

  it('marks resolved entries with a note, readable (no opacity) and no Retry button', () => {
    setup([resolved])
    expect(screen.getByTestId('dead-letter-row').className).not.toContain('opacity-50')
    expect(screen.getByText('A later success arrived')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull()
  })

  it('opens the drawer from the keyboard with Enter on the row open button', async () => {
    setup([lost])
    screen.getByRole('button', { name: `Open dead letter ${lost.taskId}` }).focus()
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('shows the full error and original task in the drawer', async () => {
    const { onLoadDetail } = setup([lost])
    await userEvent.click(screen.getByTestId('dead-letter-row'))
    expect(onLoadDetail).toHaveBeenCalledWith(lost)
    await waitFor(() => expect(screen.getByText('scan it')).toBeInTheDocument())
    expect(within(screen.getByRole('dialog')).getByText('delivered 5 times')).toBeInTheDocument()
  })

  it('shows a retry error', async () => {
    setup([lost], vi.fn().mockRejectedValue(new Error('dead letter t1 is retried')))
    await userEvent.click(screen.getByRole('button', { name: /Retry/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('dead letter t1 is retried')
  })

  it('sanitises the retry banner text (ANSI, control character, bidi override)', async () => {
    setup([lost], vi.fn().mockRejectedValue(new Error('dead letter \u001b[31mt1\u0007\u202e is retried')))
    await userEvent.click(screen.getByRole('button', { name: /Retry/ }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Retry failed: dead letter t1 is retried')
    expect(alert.textContent).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202e\u001b]/)
  })

  describe('earlier attempts', () => {
    const attempt1: DeadLetter = { ...lost, taskId: 'a1', attempt: 1, reason: 'timeout', error: 'timed out after 30m\nmore detail' }
    const attempt2: DeadLetter = { ...lost, taskId: 'a2', attempt: 2, reason: 'failed', error: 'usage limit reached', retryOf: 'a1' }

    it('shows the reason and first error line of the earlier attempt', async () => {
      const onLoadEntry = loaderFrom({ a1: attempt1 })
      setup([attempt2], undefined, onLoadEntry)
      await userEvent.click(screen.getByTestId('dead-letter-row'))
      const section = await screen.findByTestId('earlier-attempts')
      expect(section).toHaveTextContent('Attempt 1:')
      expect(section).toHaveTextContent('timeout')
      expect(section).toHaveTextContent('timed out after 30m')
      expect(section).not.toHaveTextContent('more detail')
      expect(onLoadEntry).toHaveBeenCalledTimes(1)
      expect(onLoadEntry).toHaveBeenCalledWith('a1', undefined, expect.any(AbortSignal))
    })

    it('makes no extra request for an entry without retryOf', async () => {
      const onLoadEntry = loaderFrom({})
      setup([lost], undefined, onLoadEntry)
      await userEvent.click(screen.getByTestId('dead-letter-row'))
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(onLoadEntry).not.toHaveBeenCalled()
      expect(screen.queryByTestId('earlier-attempts')).toBeNull()
    })

    it('shows nothing and no error when the earlier entry is gone (404)', async () => {
      const onLoadEntry = loaderFrom({})
      setup([attempt2], undefined, onLoadEntry)
      await userEvent.click(screen.getByTestId('dead-letter-row'))
      await waitFor(() => expect(onLoadEntry).toHaveBeenCalledWith('a1', undefined, expect.any(AbortSignal)))
      // Wait for the 404 to settle before asserting absence, so the assertion cannot pass early.
      await expect(onLoadEntry.mock.results[0].value).rejects.toBeInstanceOf(ApiError)
      expect(screen.queryByTestId('earlier-attempts')).toBeNull()
      expect(screen.queryByText(/could not be loaded/)).toBeNull()
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('shows a non-404 load failure as sanitised text', async () => {
      const onLoadEntry = vi.fn(() => Promise.reject(new Error('gateway \u001b[31mdown\u0007\u202e now')))
      setup([attempt2], undefined, onLoadEntry)
      await userEvent.click(screen.getByTestId('dead-letter-row'))
      const note = await screen.findByText(/could not be loaded/)
      expect(note).toHaveTextContent('Earlier attempts could not be loaded: gateway down now')
      expect(note.textContent).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202e\u001b]/)
    })

    it('aborts the in-flight earlier-attempt request when the view unmounts', async () => {
      const signals: AbortSignal[] = []
      const onLoadEntry = vi.fn((_taskId: string, _table?: string, signal?: AbortSignal) => {
        signals.push(signal!)
        return new Promise<DeadLetter>(() => {})
      })
      const { unmount } = render(<MemoryRouter><DeadLettersView entries={[attempt2]} onRetry={vi.fn()} onLoadDetail={(e) => Promise.resolve(e)} onLoadEntry={onLoadEntry} /></MemoryRouter>)
      await userEvent.click(screen.getByTestId('dead-letter-row'))
      await waitFor(() => expect(signals).toHaveLength(1))
      expect(signals[0].aborted).toBe(false)
      unmount()
      expect(signals[0].aborted).toBe(true)
    })

    it('follows the chain at most three steps back, oldest first', async () => {
      const b = (n: number, retryOf?: string): DeadLetter => ({ ...lost, taskId: `b${n}`, attempt: n, reason: `r${n}`, error: `e${n}`, retryOf })
      const top = b(5, 'b4')
      const onLoadEntry = loaderFrom({ b4: b(4, 'b3'), b3: b(3, 'b2'), b2: b(2, 'b1'), b1: b(1) })
      setup([top], undefined, onLoadEntry)
      await userEvent.click(screen.getByTestId('dead-letter-row'))
      const section = await screen.findByTestId('earlier-attempts')
      expect(onLoadEntry).toHaveBeenCalledTimes(3)
      const text = section.textContent ?? ''
      expect(text).not.toContain('Attempt 1:')
      expect(text.indexOf('Attempt 2:')).toBeLessThan(text.indexOf('Attempt 3:'))
      expect(text.indexOf('Attempt 3:')).toBeLessThan(text.indexOf('Attempt 4:'))
    })
  })

  describe('bulk retry', () => {
    const o = (n: number, extra: Partial<DeadLetter> = {}): DeadLetter => ({ ...lost, taskId: `o${n}`, ...extra })
    const res = (id: string): RetryResult => ({ taskId: `${id}-r2`, retryOf: id, attempt: 2, knight: 'galahad' })

    it('does not offer chain-owned or non-open rows for selection', () => {
      setup([lost, chain, resolved])
      expect(screen.getByLabelText('Select t1')).toBeInTheDocument()
      expect(screen.queryByLabelText('Select t2')).toBeNull()
      expect(screen.queryByLabelText('Select t3')).toBeNull()
    })

    it('select all respects the filters', async () => {
      setup([o(1), o(2), o(3, { knight: 'rt-ui' })])
      await userEvent.selectOptions(screen.getByLabelText('Knight'), 'galahad')
      await userEvent.click(screen.getByLabelText('Select all shown'))
      expect(screen.getByRole('button', { name: 'Retry 2 selected' })).toBeInTheDocument()
      await userEvent.selectOptions(screen.getByLabelText('Knight'), '')
      expect(screen.getByRole('button', { name: 'Retry 2 selected' })).toBeInTheDocument()
      expect(screen.getByLabelText('Select o3')).not.toBeChecked()
    })

    it('retries in order after confirmation, survives a failure and shows results per row', async () => {
      const calls: string[] = []
      const onRetry = vi.fn(async (e: DeadLetter) => {
        calls.push(e.taskId)
        if (e.taskId === 'o2') throw new ApiError(409, 'already retried')
        return res(e.taskId)
      })
      setup([o(1), o(2), o(3)], onRetry)
      await userEvent.click(screen.getByLabelText('Select all shown'))
      await userEvent.click(screen.getByRole('button', { name: 'Retry 3 selected' }))
      const dialog = screen.getByRole('dialog')
      expect(dialog.textContent).toContain('3 tasks')
      expect(dialog.textContent).toContain('galahad')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Retry 3' }))
      await waitFor(() => expect(screen.getByTestId('bulk-summary').textContent).toBe('Retried 2, failed 1'))
      expect(calls).toEqual(['o1', 'o2', 'o3'])
      expect(onRetry).toHaveBeenCalledWith(expect.anything(), false)
      expect(screen.getByText('Retried as o1-r2')).toBeInTheDocument()
      expect(screen.getByText('Retried as o3-r2')).toBeInTheDocument()
      expect(screen.getByText(/Retry failed: already retried/)).toBeInTheDocument()
    })

    it('a successful single-row retry clears that row stale bulk error', async () => {
      let failO2 = true
      const onRetry = vi.fn(async (e: DeadLetter) => {
        if (e.taskId === 'o2' && failO2) { failO2 = false; throw new ApiError(409, 'already retried') }
        return res(e.taskId)
      })
      setup([o(1), o(2)], onRetry)
      await userEvent.click(screen.getByLabelText('Select all shown'))
      await userEvent.click(screen.getByRole('button', { name: 'Retry 2 selected' }))
      await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Retry 2' }))
      await waitFor(() => expect(screen.getByTestId('bulk-summary').textContent).toBe('Retried 1, failed 1'))
      const row = screen.getByLabelText('Select o2').closest('tr') as HTMLElement
      expect(within(row).getByRole('alert')).toHaveTextContent('Retry failed: already retried')
      await userEvent.click(within(row).getByRole('button', { name: 'Retry' }))
      expect(await screen.findByText('Retried as o2-r2')).toBeInTheDocument()
      expect(screen.queryByText(/Retry failed: already retried/)).toBeNull()
    })

    it('stops adding retries when the view unmounts', async () => {
      let release!: () => void
      const onRetry = vi.fn((e: DeadLetter) => new Promise<RetryResult>((r) => { release = () => r(res(e.taskId)) }))
      const onLoadDetail = vi.fn()
      const { unmount } = render(<MemoryRouter><DeadLettersView entries={[o(1), o(2)]} onRetry={onRetry} onLoadDetail={onLoadDetail} onLoadEntry={vi.fn()} /></MemoryRouter>)
      await userEvent.click(screen.getByLabelText('Select all shown'))
      await userEvent.click(screen.getByRole('button', { name: 'Retry 2 selected' }))
      await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Retry 2' }))
      await waitFor(() => expect(onRetry).toHaveBeenCalledTimes(1))
      unmount()
      release()
      await new Promise((r) => setTimeout(r, 20))
      expect(onRetry).toHaveBeenCalledTimes(1)
    })
  })
})

describe('DeadLettersView races and errors', () => {
  it('shows no empty state when the load failed with no entries', () => {
    render(<MemoryRouter><DeadLettersView entries={[]} error="Failed to fetch" onRetry={vi.fn()} onLoadDetail={vi.fn()} onLoadEntry={vi.fn()} /></MemoryRouter>)
    expect(screen.getByText('Failed to fetch')).toBeInTheDocument()
    expect(screen.queryByText('No failed or lost tasks')).toBeNull()
  })

  it('shows all rows when a refresh drops the selected knight', async () => {
    const props = { onRetry: vi.fn(), onLoadDetail: vi.fn(), onLoadEntry: vi.fn() }
    const { rerender } = render(<MemoryRouter><DeadLettersView entries={[lost, chain]} {...props} /></MemoryRouter>)
    await userEvent.selectOptions(screen.getByLabelText('Knight'), 'rt-ui')
    expect(screen.getAllByTestId('dead-letter-row')).toHaveLength(1)
    rerender(<MemoryRouter><DeadLettersView entries={[lost]} {...props} /></MemoryRouter>)
    expect(screen.getAllByTestId('dead-letter-row')).toHaveLength(1)
    expect(screen.getByLabelText('Knight')).toHaveValue('')
  })

  it('keeps the detail of the last clicked row when answers arrive out of order', async () => {
    const other: DeadLetter = { ...chain, error: 'B error text' }
    const resolvers: Record<string, (d: DeadLetter) => void> = {}
    const onLoadDetail = vi.fn((e: DeadLetter) => new Promise<DeadLetter>((r) => { resolvers[e.taskId] = r }))
    render(<MemoryRouter><DeadLettersView entries={[lost, other]} onRetry={vi.fn()} onLoadDetail={onLoadDetail} onLoadEntry={loaderFrom({})} /></MemoryRouter>)
    const rows = screen.getAllByTestId('dead-letter-row')
    await userEvent.click(rows[0])
    await userEvent.click(rows[1])
    resolvers['t2'](other)
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByText('B error text')).toBeInTheDocument())
    resolvers['t1'](lost)
    await new Promise((r) => setTimeout(r, 10))
    expect(within(screen.getByRole('dialog')).getByText('B error text')).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).queryByText('delivered 5 times')).toBeNull()
  })
})

describe('DeadLettersView trace link', () => {
  const traceId = '0af7651916cd43dd8448eb211c80319c'

  it('shows View trace in the drawer of an entry with a trace ID when a viewer is configured', async () => {
    resetPolledStore()
    vi.mocked(apiGet).mockResolvedValue({ traceUrlTemplate: 'https://t.example/trace/{traceId}' })
    setup([{ ...lost, traceId }])
    await userEvent.click(screen.getAllByTestId('dead-letter-row')[0])
    await screen.findByText('Original task')
    const link = await screen.findByRole('link', { name: /View trace/ })
    expect(link).toHaveAttribute('href', `https://t.example/trace/${traceId}`)
  })

  it('shows no trace link for an entry without a trace ID', async () => {
    resetPolledStore()
    vi.mocked(apiGet).mockResolvedValue({ traceUrlTemplate: 'https://t.example/trace/{traceId}' })
    setup([lost])
    await userEvent.click(screen.getAllByTestId('dead-letter-row')[0])
    await screen.findByText('Original task')
    await waitFor(() => expect(apiGet).toHaveBeenCalled())
    expect(screen.queryByRole('link', { name: /View trace/ })).toBeNull()
  })
})

describe('DeadLettersView retry guard', () => {
  it('ignores a confirmed forced retry while a bulk retry is running', async () => {
    const onRetry = vi.fn(() => new Promise<RetryResult>(() => {}))
    setup([lost, chain], onRetry)
    await userEvent.click(screen.getByRole('button', { name: 'Retry outside the chain' }))
    const dialog = screen.getByRole('dialog', { name: 'Retry outside the chain?' })
    await userEvent.click(screen.getByLabelText('Select t1'))
    await userEvent.click(screen.getByRole('button', { name: 'Retry 1 selected' }))
    await userEvent.click(screen.getByRole('button', { name: 'Retry 1' }))
    await waitFor(() => expect(onRetry).toHaveBeenCalledTimes(1))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retry outside the chain' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onRetry).toHaveBeenCalledWith(lost, false)
  })
})

describe('DeadLettersView table content', () => {
  it('labels every column', () => {
    setup([lost])
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual(['', 'Time', 'Knight', 'Reason', 'Error', 'Attempt', 'Chain / step', 'State', 'Actions'])
  })

  it('shows chain and step, the chain alone, or a dash', () => {
    setup([
      { ...lost, taskId: 'c1', chainName: 'pipe', stepName: 'build' },
      { ...lost, taskId: 'c2', chainName: 'solo' },
      { ...lost, taskId: 'c3' },
    ])
    const cells = screen.getAllByTestId('dead-letter-row').map((r) => within(r).getAllByRole('cell')[6].textContent)
    expect(cells).toEqual(['pipe / build', 'solo', '—'])
  })

  it('styles the state badge per state and falls back to the resolved style', () => {
    setup([{ ...lost, taskId: 's1' }, { ...lost, taskId: 's2', state: 'retried' }, { ...lost, taskId: 's3', state: 'resolved' }, { ...lost, taskId: 's4', state: 'weird' as DeadLetter['state'] }])
    expect(screen.getByText('open')).toHaveClass('text-red-300')
    expect(screen.getByText('retried')).toHaveClass('text-blue-300')
    expect(screen.getByText('resolved')).toHaveClass('text-gray-400')
    expect(screen.getByText('weird')).toHaveClass('text-gray-400')
  })

  it('shows the resolved note only on resolved rows', () => {
    setup([lost, resolved])
    expect(screen.getAllByText('A later success arrived')).toHaveLength(1)
  })

  it('lists knights and reasons sorted, without duplicates, and follows new entries', () => {
    const props = { onRetry: vi.fn(), onLoadDetail: vi.fn(), onLoadEntry: vi.fn() }
    const mk = (id: string, knight: string, reason: string): DeadLetter => ({ ...lost, taskId: id, knight, reason })
    const { rerender } = render(<MemoryRouter><DeadLettersView entries={[mk('a', 'rt-ui', 'timeout'), mk('b', 'bors', 'lost'), mk('c', 'rt-ui', 'lost')]} {...props} /></MemoryRouter>)
    const opts = (label: string) => within(screen.getByLabelText(label)).getAllByRole('option').map((o) => o.textContent)
    expect(opts('Knight')).toEqual(['All knights', 'bors', 'rt-ui'])
    expect(opts('Reason')).toEqual(['All reasons', 'lost', 'timeout'])
    rerender(<MemoryRouter><DeadLettersView entries={[mk('a', 'rt-ui', 'timeout'), mk('d', 'agravain', 'failed')]} {...props} /></MemoryRouter>)
    expect(opts('Knight')).toEqual(['All knights', 'agravain', 'rt-ui'])
    expect(opts('Reason')).toEqual(['All reasons', 'failed', 'timeout'])
  })

  it('filters by reason and by knight together', async () => {
    setup([lost, chain])
    await userEvent.selectOptions(screen.getByLabelText('Reason'), 'lost')
    expect(screen.getAllByTestId('dead-letter-row')).toHaveLength(1)
    expect(screen.getByTestId('dead-letter-row')).toHaveTextContent('galahad')
    await userEvent.selectOptions(screen.getByLabelText('Knight'), 'rt-ui')
    expect(screen.queryAllByTestId('dead-letter-row')).toHaveLength(0)
    expect(screen.getByText('No failed or lost tasks')).toBeInTheDocument()
  })

  it('does not bring a vanished knight or reason selection back when it returns', async () => {
    const props = { onRetry: vi.fn(), onLoadDetail: vi.fn(), onLoadEntry: vi.fn() }
    const ui: DeadLetter = { ...chain, taskId: 'x1' }
    const ui2: DeadLetter = { ...lost, taskId: 'x2', knight: 'rt-ui', reason: 'failed' }
    const view = (entries: DeadLetter[]) => <MemoryRouter><DeadLettersView entries={entries} {...props} /></MemoryRouter>
    const { rerender } = render(view([lost, ui]))
    await userEvent.selectOptions(screen.getByLabelText('Knight'), 'rt-ui')
    await userEvent.selectOptions(screen.getByLabelText('Reason'), 'failed')
    rerender(view([lost]))
    expect(screen.getByLabelText('Knight')).toHaveValue('')
    expect(screen.getByLabelText('Reason')).toHaveValue('')
    rerender(view([lost, ui2]))
    expect(screen.getByLabelText('Knight')).toHaveValue('')
    expect(screen.getByLabelText('Reason')).toHaveValue('')
    expect(screen.getAllByTestId('dead-letter-row')).toHaveLength(2)
  })

  it('shows a spinner while loading with no entries, but the rows once there are some', () => {
    const props = { onRetry: vi.fn(), onLoadDetail: vi.fn(), onLoadEntry: vi.fn() }
    const { rerender } = render(<MemoryRouter><DeadLettersView entries={[]} loading {...props} /></MemoryRouter>)
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()
    expect(screen.queryByText('No failed or lost tasks')).toBeNull()
    rerender(<MemoryRouter><DeadLettersView entries={[lost]} loading {...props} /></MemoryRouter>)
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull()
    expect(screen.getAllByTestId('dead-letter-row')).toHaveLength(1)
  })

  it('shows the empty state beside an error when a filter hides every row', async () => {
    const props = { onRetry: vi.fn(), onLoadDetail: vi.fn(), onLoadEntry: vi.fn() }
    render(<MemoryRouter><DeadLettersView entries={[lost, chain]} error="refresh failed" {...props} /></MemoryRouter>)
    await userEvent.selectOptions(screen.getByLabelText('Knight'), 'rt-ui')
    await userEvent.selectOptions(screen.getByLabelText('Reason'), 'lost')
    expect(screen.getByText('refresh failed')).toBeInTheDocument()
    expect(screen.getByText('No failed or lost tasks')).toBeInTheDocument()
  })

  it('keeps entries with the same task id in different tables apart', async () => {
    setup([{ ...lost, table: 'a' }, { ...lost, table: 'b' }])
    const boxes = screen.getAllByLabelText('Select t1')
    await userEvent.click(boxes[0])
    expect(boxes[0]).toBeChecked()
    expect(boxes[1]).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Retry 1 selected' })).toBeInTheDocument()
  })

  it('does not open the drawer when the checkbox cell is clicked', async () => {
    setup([lost])
    await userEvent.click(screen.getByLabelText('Select t1'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('DeadLettersView drawer content', () => {
  it('names the drawer after the task and closes on Escape and on Close', async () => {
    setup([lost])
    await userEvent.click(screen.getByTestId('dead-letter-row'))
    expect(screen.getByRole('dialog', { name: 'Dead letter t1' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await userEvent.click(screen.getByTestId('dead-letter-row'))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows chain, step and the retried-as link only when present', async () => {
    const full: DeadLetter = { ...chain, state: 'retried', retriedAs: 'new task/1' }
    setup([full, { ...lost, taskId: 'plain' }, { ...chain, taskId: 'nostep', stepName: undefined }])
    const rows = screen.getAllByTestId('dead-letter-row')
    await userEvent.click(rows[0])
    let dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Chain')).toBeInTheDocument()
    expect(within(dialog).getByText('pipe / build')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'new task/1' })).toHaveAttribute('href', '/live?task=new%20task%2F1')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(rows[1])
    dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByText('Chain')).toBeNull()
    expect(within(dialog).queryByText('Retried as')).toBeNull()
    expect(dialog.querySelector('dd:empty')).toBeNull()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(rows[2])
    expect(within(screen.getByRole('dialog')).getByText('pipe')).toBeInTheDocument()
  })

  it('notes a resolved entry in the drawer, and not an open one', async () => {
    setup([lost, resolved])
    const rows = screen.getAllByTestId('dead-letter-row')
    await userEvent.click(rows[0])
    expect(screen.queryByText('A later success arrived for this task.')).toBeNull()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(rows[1])
    expect(screen.getByText('A later success arrived for this task.')).toBeInTheDocument()
  })

  it('prefers the loaded error, falls back to the listed one, then to (none)', async () => {
    const resolvers: Record<string, (d: DeadLetter) => void> = {}
    const onLoadDetail = vi.fn((e: DeadLetter) => new Promise<DeadLetter>((r) => { resolvers[e.taskId] = r }))
    const noErr: DeadLetter = { ...lost, taskId: 'n1', error: undefined }
    render(<MemoryRouter><DeadLettersView entries={[lost, noErr]} onRetry={vi.fn()} onLoadDetail={onLoadDetail} onLoadEntry={loaderFrom({})} /></MemoryRouter>)
    const rows = screen.getAllByTestId('dead-letter-row')
    await userEvent.click(rows[0])
    const dialog = () => screen.getByRole('dialog')
    expect(within(dialog()).getByText('delivered 5 times')).toBeInTheDocument()
    expect(within(dialog()).getByRole('status', { name: 'Loading' })).toBeInTheDocument()
    resolvers.t1({ ...lost, error: 'full error text', task: undefined })
    expect(await within(dialog()).findByText('full error text')).toBeInTheDocument()
    expect(within(dialog()).queryByText('delivered 5 times')).toBeNull()
    expect(within(dialog()).getByText('(no payload)')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(rows[1])
    expect(within(dialog()).getByText('(none)')).toBeInTheDocument()
    // The previous entry's detail must not linger while the new one loads.
    expect(within(dialog()).queryByText('full error text')).toBeNull()
    expect(within(dialog()).queryByText('(no payload)')).toBeNull()
  })

  it('shows a detail load failure, ignores a stale one, and clears it on the next open', async () => {
    const rejecters: Record<string, (e: unknown) => void> = {}
    const onLoadDetail = vi.fn((e: DeadLetter) => new Promise<DeadLetter>((_, rej) => { rejecters[e.taskId] = rej }))
    render(<MemoryRouter><DeadLettersView entries={[lost, chain]} onRetry={vi.fn()} onLoadDetail={onLoadDetail} onLoadEntry={loaderFrom({})} /></MemoryRouter>)
    const rows = screen.getAllByTestId('dead-letter-row')
    await userEvent.click(rows[0])
    rejecters.t1(new Error('detail down'))
    expect(await screen.findByText('detail down')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(rows[1])
    expect(screen.queryByText('detail down')).toBeNull()
    expect(within(screen.getByRole('dialog')).getByRole('status', { name: 'Loading' })).toBeInTheDocument()
    rejecters.t2('plain string')
    expect(await screen.findByText('failed to load')).toBeInTheDocument()
    rejecters.t1(new Error('late failure'))
    await new Promise((r) => setTimeout(r, 10))
    expect(screen.queryByText('late failure')).toBeNull()
    expect(screen.getByText('failed to load')).toBeInTheDocument()
  })

  it('ignores a late detail failure of an entry that is no longer open', async () => {
    const rejecters: Record<string, (e: unknown) => void> = {}
    const onLoadDetail = vi.fn((e: DeadLetter) => new Promise<DeadLetter>((_, rej) => { rejecters[e.taskId] = rej }))
    render(<MemoryRouter><DeadLettersView entries={[lost, chain]} onRetry={vi.fn()} onLoadDetail={onLoadDetail} onLoadEntry={loaderFrom({})} /></MemoryRouter>)
    const rows = screen.getAllByTestId('dead-letter-row')
    await userEvent.click(rows[0])
    await userEvent.keyboard('{Escape}')
    await userEvent.click(rows[1])
    rejecters.t1(new Error('late failure'))
    await new Promise((r) => setTimeout(r, 10))
    expect(screen.queryByText('late failure')).toBeNull()
    expect(within(screen.getByRole('dialog')).getByRole('status', { name: 'Loading' })).toBeInTheDocument()
  })
})

describe('DeadLettersView earlier attempts edge cases', () => {
  const a1: DeadLetter = { ...lost, taskId: 'a1', attempt: 1, reason: 'timeout', error: undefined }
  const a2: DeadLetter = { ...lost, taskId: 'a2', attempt: 2, retryOf: 'a1', error: 'second' }
  const other: DeadLetter = { ...lost, taskId: 'other' }

  const pendingLoader = () => {
    const calls: { id: string; resolve: (d: DeadLetter) => void; reject: (e: unknown) => void }[] = []
    const fn = vi.fn((id: string) => new Promise<DeadLetter>((resolve, reject) => { calls.push({ id, resolve, reject }) }))
    return { fn, calls }
  }

  it('shows an attempt with no error without an extra error element', async () => {
    setup([a2], undefined, loaderFrom({ a1 }))
    await userEvent.click(screen.getByTestId('dead-letter-row'))
    const item = within(await screen.findByTestId('earlier-attempts')).getByRole('listitem')
    expect(item.querySelectorAll('span')).toHaveLength(2)
  })

  it('does not warn about duplicate keys when several earlier attempts are listed', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const b = (n: number, retryOf?: string): DeadLetter => ({ ...lost, taskId: `b${n}`, attempt: n, retryOf, error: `e${n}` })
    setup([b(3, 'b2')], undefined, loaderFrom({ b2: b(2, 'b1'), b1: b(1) }))
    await userEvent.click(screen.getByTestId('dead-letter-row'))
    await screen.findByTestId('earlier-attempts')
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('clears an earlier-attempt error when another entry is opened', async () => {
    const failing = vi.fn((id: string) => (id === 'a1' ? Promise.reject(new Error('gateway down')) : Promise.reject(new ApiError(404, 'x'))))
    setup([a2, other], undefined, failing)
    const rows = screen.getAllByTestId('dead-letter-row')
    await userEvent.click(rows[0])
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(rows[1])
    expect(screen.queryByText(/could not be loaded/)).toBeNull()
    expect(failing).toHaveBeenCalledTimes(1)
  })

  it('clears listed earlier attempts when another entry is opened', async () => {
    setup([a2, other], undefined, loaderFrom({ a1 }))
    const rows = screen.getAllByTestId('dead-letter-row')
    await userEvent.click(rows[0])
    await screen.findByTestId('earlier-attempts')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(rows[1])
    expect(screen.queryByTestId('earlier-attempts')).toBeNull()
  })

  it('shows a server error (not 404) as a note', async () => {
    setup([a2], undefined, vi.fn(() => Promise.reject(new ApiError(500, 'server broke'))))
    await userEvent.click(screen.getByTestId('dead-letter-row'))
    expect(await screen.findByText(/server broke/)).toBeInTheDocument()
  })

  it('falls back to a generic note for a rejection that is not an Error', async () => {
    setup([a2], undefined, vi.fn(() => Promise.reject('nope')))
    await userEvent.click(screen.getByTestId('dead-letter-row'))
    expect(await screen.findByText('Earlier attempts could not be loaded: failed to load')).toBeInTheDocument()
  })

  it('shows an error that is not an ApiError even when it carries a 404 status', async () => {
    const err = Object.assign(new Error('odd 404'), { status: 404 })
    setup([a2], undefined, vi.fn(() => Promise.reject(err)))
    await userEvent.click(screen.getByTestId('dead-letter-row'))
    expect(await screen.findByText(/odd 404/)).toBeInTheDocument()
  })

  it('stops the walk when the selection changes while a request is in flight', async () => {
    const { fn, calls } = pendingLoader()
    setup([a2, other], undefined, fn)
    const rows = screen.getAllByTestId('dead-letter-row')
    await userEvent.click(rows[0])
    await waitFor(() => expect(calls).toHaveLength(1))
    await userEvent.keyboard('{Escape}')
    await userEvent.click(rows[1])
    calls[0].resolve({ ...a1, retryOf: 'a0' })
    await new Promise((r) => setTimeout(r, 10))
    expect(fn).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('earlier-attempts')).toBeNull()
  })

  it('ignores a failure that arrives after the selection changed', async () => {
    const { fn, calls } = pendingLoader()
    setup([a2, other], undefined, fn)
    const rows = screen.getAllByTestId('dead-letter-row')
    await userEvent.click(rows[0])
    await waitFor(() => expect(calls).toHaveLength(1))
    await userEvent.keyboard('{Escape}')
    await userEvent.click(rows[1])
    calls[0].reject(new Error('late'))
    await new Promise((r) => setTimeout(r, 10))
    expect(screen.queryByText(/could not be loaded/)).toBeNull()
  })
})

describe('DeadLettersView retry and bulk details', () => {
  const o = (n: number, extra: Partial<DeadLetter> = {}): DeadLetter => ({ ...lost, taskId: `o${n}`, ...extra })
  const res = (id: string): RetryResult => ({ taskId: `${id}-r2`, retryOf: id, attempt: 2, knight: 'galahad' })

  it('shows Retrying… on the row being retried, and Retry again after a failure', async () => {
    let fail!: (e: unknown) => void
    const onRetry = vi.fn(() => new Promise<RetryResult>((_, rej) => { fail = rej }))
    setup([lost], onRetry)
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.getByRole('button', { name: 'Retrying…' })).toBeDisabled()
    fail('plain')
    expect(await screen.findByText('Retry failed: retry failed')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
  })

  it('clears a previous retry error when the next retry starts', async () => {
    let n = 0
    const onRetry = vi.fn(() => (n++ === 0 ? Promise.reject(new Error('first failed')) : new Promise<RetryResult>(() => {})))
    setup([o(1), o(2)], onRetry)
    await userEvent.click(within(screen.getAllByTestId('dead-letter-row')[0]).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Retry failed: first failed')).toBeInTheDocument()
    await userEvent.click(within(screen.getAllByTestId('dead-letter-row')[1]).getByRole('button', { name: 'Retry' }))
    expect(screen.queryByText('Retry failed: first failed')).toBeNull()
  })

  it('closes the chain confirmation as soon as it is confirmed, and on Cancel', async () => {
    const onRetry = vi.fn(() => new Promise<RetryResult>(() => {}))
    setup([chain], onRetry)
    await userEvent.click(screen.getByRole('button', { name: 'Retry outside the chain' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onRetry).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Retry outside the chain' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Retry outside the chain' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('selects and unselects single rows and all rows, and counts only selectable ones', async () => {
    setup([o(1), o(2), chain, resolved])
    const all = screen.getByLabelText('Select all shown')
    expect(all).not.toBeChecked()
    await userEvent.click(screen.getByLabelText('Select o1'))
    expect(screen.getByRole('button', { name: 'Retry 1 selected' })).toBeInTheDocument()
    expect(all).not.toBeChecked()
    await userEvent.click(screen.getByLabelText('Select o2'))
    expect(all).toBeChecked()
    await userEvent.click(screen.getByLabelText('Select o2'))
    expect(screen.getByLabelText('Select o2')).not.toBeChecked()
    await userEvent.click(screen.getByLabelText('Select o1'))
    expect(screen.queryByRole('button', { name: /selected/ })).toBeNull()
    await userEvent.click(all)
    expect(screen.getByRole('button', { name: 'Retry 2 selected' })).toBeInTheDocument()
    await userEvent.click(all)
    expect(screen.queryByRole('button', { name: /selected/ })).toBeNull()
    expect(screen.getByLabelText('Select o1')).not.toBeChecked()
  })

  it('disables select all when nothing is selectable', () => {
    setup([resolved])
    const all = screen.getByLabelText('Select all shown')
    expect(all).toBeDisabled()
    expect(all).not.toBeChecked()
  })

  it('words the bulk confirmation for one task and for several knights, and closes it', async () => {
    setup([o(1), o(2, { knight: 'bors' }), o(3)])
    await userEvent.click(screen.getByLabelText('Select o1'))
    await userEvent.click(screen.getByRole('button', { name: 'Retry 1 selected' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Retry 1 task one after another for: galahad.')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await userEvent.click(screen.getByLabelText('Select o2'))
    await userEvent.click(screen.getByLabelText('Select o3'))
    await userEvent.click(screen.getByRole('button', { name: 'Retry 3 selected' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Retry 3 tasks one after another for: bors, galahad.')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows progress, marks the current row, and closes the confirmation while running', async () => {
    const resolvers: Record<string, () => void> = {}
    const onRetry = vi.fn((e: DeadLetter) => new Promise<RetryResult>((resolve, reject) => {
      resolvers[e.taskId] = () => (e.taskId === 'o1' ? reject(new Error('nope')) : resolve(res(e.taskId)))
    }))
    setup([o(1), o(2), o(3)], onRetry)
    await userEvent.click(screen.getByLabelText('Select all shown'))
    await userEvent.click(screen.getByRole('button', { name: 'Retry 3 selected' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Retry 3' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    const summary = screen.getByTestId('bulk-summary')
    expect(summary).toHaveTextContent('Retrying 1 of 3…')
    const rowOf = (id: string) => screen.getByLabelText(`Select ${id}`).closest('tr') as HTMLElement
    expect(within(rowOf('o1')).getByRole('button', { name: 'Retrying…' })).toBeDisabled()
    expect(within(rowOf('o2')).getByRole('button', { name: 'Retry' })).toBeDisabled()
    resolvers.o1()
    await waitFor(() => expect(summary).toHaveTextContent('Retrying 2 of 3…'))
    resolvers.o2()
    await waitFor(() => expect(summary).toHaveTextContent('Retrying 3 of 3…'))
    resolvers.o3()
    await waitFor(() => expect(summary).toHaveTextContent('Retried 2, failed 1'))
    expect(screen.getByLabelText('Select o1')).not.toBeChecked()
    expect(screen.queryByRole('button', { name: /selected/ })).toBeNull()
    expect(within(rowOf('o1')).getByRole('button', { name: 'Retry' })).toBeEnabled()
  })

  it('clears an earlier retry error when a bulk retry starts', async () => {
    let n = 0
    const onRetry = vi.fn(() => (n++ === 0 ? Promise.reject(new Error('first failed')) : new Promise<RetryResult>(() => {})))
    setup([o(1), o(2)], onRetry)
    await userEvent.click(within(screen.getAllByTestId('dead-letter-row')[0]).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Retry failed: first failed')).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Select o2'))
    await userEvent.click(screen.getByRole('button', { name: 'Retry 1 selected' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Retry 1' }))
    expect(screen.queryByText('Retry failed: first failed')).toBeNull()
  })

  it('shows a generic message for a bulk failure that is not an Error', async () => {
    setup([o(1)], vi.fn().mockRejectedValue('plain'))
    await userEvent.click(screen.getByLabelText('Select o1'))
    await userEvent.click(screen.getByRole('button', { name: 'Retry 1 selected' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Retry 1' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Retry failed: retry failed')
  })
})
