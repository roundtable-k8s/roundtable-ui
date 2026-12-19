import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { formatTimestamp, formatDay } from '../lib/format'
import { CostDetailsPanel, type CostDetailsPanelProps } from './CostDetailsPanel'

const props = (over: Partial<CostDetailsPanelProps> = {}): CostDetailsPanelProps => ({
  entries: [{ knight: 'galahad', cost: 2, timestamp: '2026-11-20T12:00:00', taskId: 't1', success: true }],
  chainRows: [], timeRange: 'week', onTimeRange: vi.fn(), expanded: true, onToggle: vi.fn(),
  onDownloadCsv: vi.fn(), eventsCoverage: 'last 1 events', ...over,
})
const r = (p: CostDetailsPanelProps) => render(<MemoryRouter><CostDetailsPanel {...p} /></MemoryRouter>)

describe('CostDetailsPanel', () => {
  it('shows tables and coverage when expanded', () => {
    r(props())
    expect(screen.getByRole('table', { name: 'Most expensive tasks' })).toBeInTheDocument()
    expect(screen.getByTestId('cost-coverage')).toHaveTextContent('last 1 events')
    expect(screen.getByText('No chain runs in this range')).toBeInTheDocument()
  })
  it('hides the body when collapsed and toggles on click', () => {
    const p = props({ expanded: false })
    r(p)
    expect(screen.queryByTestId('cost-coverage')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Cost Details/ }))
    expect(p.onToggle).toHaveBeenCalled()
  })
  it('fires range and csv callbacks', () => {
    const p = props()
    r(p)
    fireEvent.click(screen.getByText('Last 24h'))
    expect(p.onTimeRange).toHaveBeenCalledWith('day')
    fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }))
    expect(p.onDownloadCsv).toHaveBeenCalled()
  })
})

describe('CostDetailsPanel bars', () => {
  it('sizes each knight bar relative to the most expensive knight', () => {
    const ts = new Date().toISOString()
    const { container } = r(props({
      timeRange: 'week',
      entries: [
        { knight: 'galahad', cost: 4, timestamp: ts, taskId: 't1', success: true },
        { knight: 'kay', cost: 1, timestamp: ts, taskId: 't2', success: true },
      ],
    }))
    const widths = Array.from(container.querySelectorAll<HTMLElement>('[style*="width"]')).map(e => e.style.width)
    expect(widths).toContain('100%')
    expect(widths).toContain('25%')
  })
})

const e = (knight: string, cost: number, timestamp: string, taskId: string, success = true) =>
  ({ knight, cost, timestamp, taskId, success })

describe('CostDetailsPanel summary', () => {
  it('shows the average cost per task, and $0.00 with no tasks', () => {
    const { unmount } = r(props({ entries: [e('galahad', 2, '2026-11-20T12:00:00', 'a'), e('kay', 4, '2026-11-20T13:00:00', 'b')] }))
    expect(screen.getByText('$3.00')).toBeInTheDocument()
    expect(screen.getByText('$6.00', { selector: '.text-2xl' })).toBeInTheDocument()
    unmount()
    r(props({ entries: [] }))
    expect(screen.getByText('$0.00', { selector: 'span.font-medium' })).toBeInTheDocument()
    expect(screen.getByText('No cost data available')).toBeInTheDocument()
    expect(screen.getByText('No trend data available')).toBeInTheDocument()
    expect(screen.getByText('No task data available')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Most expensive tasks' })).toBeNull()
  })
  it('recomputes the figures when the entries change', () => {
    const { rerender } = r(props({ entries: [e('galahad', 2, '2026-11-20T12:00:00', 'a')] }))
    expect(screen.getByText('$2.00', { selector: '.text-2xl' })).toBeInTheDocument()
    rerender(<MemoryRouter><CostDetailsPanel {...props({ entries: [e('galahad', 5, '2026-11-20T12:00:00', 'a')] })} /></MemoryRouter>)
    expect(screen.getByText('$5.00', { selector: '.text-2xl' })).toBeInTheDocument()
  })
  it('shows the failure count only for knights that have failures', () => {
    r(props({ entries: [
      e('galahad', 2, '2026-11-20T12:00:00', 'a', false), e('galahad', 1, '2026-11-20T12:00:00', 'b', false),
      e('kay', 1, '2026-11-20T12:00:00', 'c'),
    ] }))
    expect(screen.getAllByText(/failed$/)).toHaveLength(1)
    expect(screen.getByText('2 failed')).toBeInTheDocument()
  })
})

describe('CostDetailsPanel daily trend', () => {
  it('scales each day against the most expensive day', () => {
    const { container } = r(props({ entries: [
      e('galahad', 4, '2026-11-20T12:00:00', 'a'), e('galahad', 1, '2026-11-21T12:00:00', 'b'),
    ] }))
    expect(screen.getByText(formatDay('2026-11-20'))).toBeInTheDocument()
    expect(screen.getByText(formatDay('2026-11-21'))).toBeInTheDocument()
    const widths = Array.from(container.querySelectorAll<HTMLElement>('[style*="width"]')).map(el => el.style.width)
    // knight bar (100%), then the two day bars
    expect(widths).toEqual(['100%', '100%', '25%'])
  })
  it('sizes a day under $1 against $1', () => {
    const { container } = r(props({ entries: [e('galahad', 0.5, '2026-11-20T12:00:00', 'a')] }))
    const widths = Array.from(container.querySelectorAll<HTMLElement>('[style*="width"]')).map(el => el.style.width)
    expect(widths).toEqual(['100%', '50%'])
  })
})

describe('CostDetailsPanel chains and range', () => {
  it('shows the chains note only when given', () => {
    const { unmount } = r(props())
    expect(screen.queryByTestId('cost-chains-truncated')).toBeNull()
    unmount()
    r(props({ chainsNote: 'Showing 50 of 80 chains' }))
    expect(screen.getByTestId('cost-chains-truncated')).toHaveTextContent('Showing 50 of 80 chains')
  })
  it('labels the ranges and marks the active one', () => {
    r(props({ timeRange: 'week' }))
    expect(screen.getByRole('button', { name: 'Last 24h' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Last 7 days' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Last 30 days' }))
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toBeInTheDocument()
  })
  it('marks the matching range pressed for day and month too', () => {
    const { unmount } = r(props({ timeRange: 'day' }))
    expect(screen.getByRole('button', { name: 'Last 24h' })).toHaveAttribute('aria-pressed', 'true')
    unmount()
    r(props({ timeRange: 'month' }))
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Last 7 days' })).toHaveAttribute('aria-pressed', 'false')
  })
  it('lists chain rows with a link, runs, latest run and cost', () => {
    r(props({ chainRows: [
      { key: 'build & ship', runs: 3, costUSD: 1.5, notionalUSD: 0, latest: '2026-11-20T12:00:00' },
      { key: 'idle', runs: 1, costUSD: null, notionalUSD: 0, latest: null },
    ] }))
    const table = screen.getByRole('table', { name: 'Cost by chain' })
    const heads = within(table).getAllByRole('columnheader')
    expect(heads.map(h => h.textContent)).toEqual(['Chain', 'Runs', 'Latest run', 'Cost'])
    const link = within(table).getByRole('link', { name: 'build & ship' })
    expect(link).toHaveAttribute('href', '/chains?chain=build%20%26%20ship')
    const rows = within(table).getAllByRole('row')
    const first = within(rows[1]).getAllByRole('cell').map(c => c.textContent)
    expect(first).toEqual(['build & ship', '3', formatTimestamp('2026-11-20T12:00:00'), '$1.50'])
    const second = within(rows[2]).getAllByRole('cell').map(c => c.textContent)
    expect(second).toEqual(['idle', '1', '—', '—'])
  })
})

describe('CostDetailsPanel most expensive tasks', () => {
  afterEach(() => vi.restoreAllMocks())
  it('lists tasks with time, cost and status', () => {
    r(props({ entries: [e('galahad', 2, '2026-11-20T12:00:00', 'task-ok'), e('kay', 1, '2026-11-20T13:00:00', 'task-bad', false)] }))
    const table = screen.getByRole('table', { name: 'Most expensive tasks' })
    const heads = within(table).getAllByRole('columnheader')
    expect(heads.map(h => h.textContent)).toEqual(['Knight', 'Task ID', 'Time', 'Cost', 'Status'])
    const rows = within(table).getAllByRole('row')
    expect(within(rows[1]).getAllByRole('cell').map(c => c.textContent)).toEqual(
      [expect.stringContaining('galahad'), 'task-ok', formatTimestamp('2026-11-20T12:00:00'), '$2.00', 'Success'])
    expect(within(rows[2]).getAllByRole('cell').map(c => c.textContent)).toEqual(
      [expect.stringContaining('kay'), 'task-bad', formatTimestamp('2026-11-20T13:00:00'), '$1.00', 'Failed'])
  })
  it('keeps each task row when the list is re-sorted', () => {
    const { rerender } = r(props({ entries: [e('galahad', 1, '2026-11-20T12:00:00', 'task-a'), e('kay', 2, '2026-11-20T13:00:00', 'task-b')] }))
    const rowA = screen.getByText('task-a').closest('tr')
    rerender(<MemoryRouter><CostDetailsPanel {...props({ entries: [e('galahad', 5, '2026-11-20T12:00:00', 'task-a'), e('kay', 2, '2026-11-20T13:00:00', 'task-b')] })} /></MemoryRouter>)
    expect(screen.getByText('task-a').closest('tr')).toBe(rowA)
  })
  it('renders tasks that share a knight and id without duplicate-key warnings', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    r(props({ entries: [e('galahad', 2, '2026-11-20T12:00:00', 'same'), e('galahad', 1, '2026-11-20T13:00:00', 'same')] }))
    const table = screen.getByRole('table', { name: 'Most expensive tasks' })
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(err.mock.calls.filter(c => String(c[0]).includes('same key'))).toHaveLength(0)
  })
})
