import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { SchedulesPage } from './Schedules'
import { apiGet, apiPost, apiDelete } from '../lib/api'
import type { Schedule } from '../lib/schedules'
import type { Trigger } from '../lib/triggers'

vi.mock('../lib/api', () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiDelete: vi.fn() }))
const mockApiGet = vi.mocked(apiGet)
const mockApiPost = vi.mocked(apiPost)
const mockApiDelete = vi.mocked(apiDelete)

function sched(over: Partial<Schedule>): Schedule {
  return {
    name: 's', namespace: 'roundtable', table: 'fleet-a', cron: '0 7 * * 1-5', timeZone: 'Europe/Berlin',
    description: 'at 07:00 on Monday to Friday', target: { kind: 'chain', summary: 'chain digest', chain: 'digest' },
    suspended: false, managedBy: 'api', ...over,
  }
}

// 90 min ahead so until() reads "in 1h" however quickly the page renders (2h would round up to "in 2h" within 500 ms).
const next = new Date(Date.now() + 90 * 60_000).toISOString()
const schedules: Schedule[] = [
  sched({
    name: 'morning-digest', managedBy: 'git', nextRunAt: next,
    lastResult: { time: new Date(Date.now() - 3600_000).toISOString(), outcome: 'started', run: 'digest-1' },
  }),
  sched({
    name: 'cluster-scan', table: 'fleet-b', cron: '0 3 * * *', timeZone: 'UTC', description: 'at 03:00',
    target: { kind: 'knight', summary: 'knight galahad', knight: 'galahad' }, suspended: true,
    lastResult: { time: new Date(Date.now() - 7200_000).toISOString(), outcome: 'failed', run: 'invoke-1' },
  }),
  sched({ name: 'weekly-report', target: { kind: 'knight', summary: 'knight gawain', knight: 'gawain' } }),
]

const triggers = [
  { name: 'cluster-scan', namespace: 'roundtable', task: 'Scan the cluster for drift\nThen open issues' },
  { name: 'morning-digest', namespace: 'roundtable', task: 'Digest for {{ .Event.Time }}' },
] as Trigger[]

function serve(list: Schedule[] = schedules) {
  mockApiGet.mockImplementation((url: string) => {
    if (url.startsWith('/api/schedules')) return Promise.resolve({ schedules: list })
    if (url === '/api/triggers') return Promise.resolve(triggers)
    return Promise.reject(new Error(`unexpected ${url}`))
  })
}

function UrlProbe() {
  return <span data-testid="url-search">{useLocation().search}</span>
}

function renderPage(path = '/schedules') {
  return render(<MemoryRouter initialEntries={[path]}><UrlProbe /><SchedulesPage /></MemoryRouter>)
}

async function rowFor(name: string) {
  const rows = (await screen.findAllByRole('row')).slice(1)
  const row = rows.find((r) => within(r).queryByText(name))
  if (!row) throw new Error(`no row for ${name}`)
  return row
}

beforeEach(() => {
  mockApiGet.mockReset()
  mockApiPost.mockReset()
  mockApiDelete.mockReset()
})

describe('SchedulesPage', () => {
  it('shows the empty state with a docs link when there are no schedules', async () => {
    serve([])
    renderPage()
    const empty = await screen.findByTestId('schedules-empty')
    expect(empty).toHaveTextContent('A schedule runs a task')
    expect(within(empty).getByRole('link', { name: /docs/i })).toHaveAttribute('href', expect.stringContaining('docs/gateway.md#schedules'))
  })

  it('lists schedules with target, task, cadence, next and last run, state and managed-by', async () => {
    serve()
    renderPage()
    const digest = await rowFor('morning-digest')
    expect(screen.getByText(/^3 schedules · What runs on a cadence/)).toBeInTheDocument()
    expect(digest).toHaveTextContent('digest')
    expect(digest).toHaveTextContent('Digest for {{ .Event.Time }}')
    expect(within(digest).getByText('at 07:00 on Monday to Friday')).toHaveAttribute('title', '0 7 * * 1-5 (Europe/Berlin)')
    expect(digest).toHaveTextContent('in 1h')
    expect(digest).toHaveTextContent('1h ago started')
    expect(digest).toHaveTextContent('Active')
    expect(within(digest).getByTestId('managed-git')).toHaveTextContent('managed in Git')
    expect(within(digest).getByLabelText('chain')).toBeInTheDocument()

    const scan = await rowFor('cluster-scan')
    expect(within(scan).getByTestId('schedule-task')).toHaveTextContent(/^Scan the cluster for drift$/)
    expect(within(scan).getByLabelText('knight')).toBeInTheDocument()
    expect(scan).toHaveTextContent('galahad')
    expect(scan).toHaveTextContent('failed')
    expect(scan).toHaveTextContent('Suspended')
    expect(within(scan).getByRole('button', { name: 'Resume cluster-scan' })).toBeInTheDocument()
    expect(within(scan).queryByTestId('managed-git')).toBeNull()
  })

  it('has no Delete for a Git-managed schedule, but Run now, Suspend', async () => {
    serve()
    renderPage()
    const digest = await rowFor('morning-digest')
    expect(within(digest).queryByRole('button', { name: /Delete/ })).toBeNull()
    expect(within(digest).getByRole('link', { name: 'morning-digest' })).toHaveAttribute('href', '/schedules/roundtable/morning-digest')
    expect(within(digest).getByRole('button', { name: 'Run morning-digest now' })).toBeInTheDocument()
    expect(within(digest).getByRole('button', { name: 'Suspend morning-digest' })).toBeInTheDocument()
    expect(within(await rowFor('weekly-report')).getByRole('button', { name: 'Delete weekly-report' })).toBeInTheDocument()
  })

  it('runs a Git-managed schedule after a confirmation that shows the task', async () => {
    serve()
    mockApiPost.mockResolvedValue({ schedule: 'morning-digest', namespace: 'roundtable', run: 'digest-2', state: 'started', target: 'chain' })
    renderPage()
    fireEvent.click(within(await rowFor('morning-digest')).getByRole('button', { name: 'Run morning-digest now' }))
    const dialog = await screen.findByTestId('run-now-dialog')
    expect(screen.getByRole('dialog', { name: 'Run morning-digest now?' })).toBeInTheDocument()
    expect(within(dialog).getByTestId('run-now-task')).toHaveTextContent('Digest for {{ .Event.Time }}')
    expect(mockApiPost).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run now' }))
    expect(await screen.findByTestId('schedule-notice')).toHaveTextContent('Started morning-digest: digest-2')
    expect(mockApiPost).toHaveBeenCalledWith('/api/schedules/roundtable/morning-digest/run', {})
    expect(screen.queryByTestId('run-now-dialog')).toBeNull()
  })

  it('shows the gateway answer when run now is skipped', async () => {
    serve()
    mockApiPost.mockRejectedValue(new Error('concurrency Forbid: run digest-1 is active'))
    renderPage()
    fireEvent.click(within(await rowFor('morning-digest')).getByRole('button', { name: 'Run morning-digest now' }))
    fireEvent.click(within(await screen.findByTestId('run-now-dialog')).getByRole('button', { name: 'Run now' }))
    expect(await screen.findByTestId('schedule-notice')).toHaveTextContent('concurrency Forbid')
  })

  it('suspends and resumes, showing a spec.suspend message', async () => {
    serve()
    mockApiPost.mockImplementation((url: string) => Promise.resolve(url.endsWith('/resume')
      ? { name: 'cluster-scan', namespace: 'roundtable', suspended: true, suspendedBy: 'spec', message: 'spec.suspend is still true' }
      : { name: 'morning-digest', namespace: 'roundtable', suspended: true, suspendedBy: 'annotation' }))
    renderPage()
    fireEvent.click(within(await rowFor('morning-digest')).getByRole('button', { name: 'Suspend morning-digest' }))
    expect(await screen.findByTestId('schedule-notice')).toHaveTextContent('Suspended morning-digest')
    expect(mockApiPost).toHaveBeenCalledWith('/api/schedules/roundtable/morning-digest/suspend', {})
    fireEvent.click(within(await rowFor('cluster-scan')).getByRole('button', { name: 'Resume cluster-scan' }))
    await waitFor(() => expect(screen.getByTestId('schedule-notice')).toHaveTextContent('cluster-scan: spec.suspend is still true'))
    expect(mockApiPost).toHaveBeenCalledWith('/api/schedules/roundtable/cluster-scan/resume', {})
  })

  it('deletes after a confirmation', async () => {
    serve()
    mockApiDelete.mockResolvedValue(null)
    renderPage()
    fireEvent.click(within(await rowFor('weekly-report')).getByRole('button', { name: 'Delete weekly-report' }))
    const dialog = await screen.findByTestId('delete-dialog')
    expect(screen.getByRole('dialog', { name: 'Delete weekly-report?' })).toBeInTheDocument()
    expect(mockApiDelete).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByTestId('schedule-notice')).toHaveTextContent('Deleted weekly-report')
    expect(mockApiDelete).toHaveBeenCalledWith('/api/schedules/roundtable/weekly-report')
  })

  it('filters by knight', async () => {
    serve()
    renderPage()
    await rowFor('morning-digest')
    fireEvent.change(screen.getByLabelText('Knight'), { target: { value: 'galahad' } })
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('cluster-scan')
  })

  it('keeps the knight filter in the URL', async () => {
    serve()
    renderPage('/schedules?knight=galahad')
    await rowFor('cluster-scan')
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('Knight'), { target: { value: 'gawain' } })
    expect(screen.getByTestId('url-search')).toHaveTextContent('?knight=gawain')
    fireEvent.change(screen.getByLabelText('Knight'), { target: { value: '' } })
    expect(screen.getByTestId('url-search').textContent).toBe('')
  })

  it('filters by state and keeps it in the URL', async () => {
    serve()
    renderPage()
    await rowFor('morning-digest')
    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'suspended' } })
    expect(screen.getByTestId('url-search')).toHaveTextContent('?state=suspended')
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('cluster-scan')
    expect(screen.getByText(/^1 of 3 schedules/)).toBeInTheDocument()
  })

  it('starts filtered from the ?state= URL parameter', async () => {
    serve()
    renderPage('/schedules?state=failing')
    await rowFor('cluster-scan')
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(1)
    expect(screen.getByLabelText('State')).toHaveValue('failing')
  })

  it('treats an unknown state in the URL as all', async () => {
    serve()
    renderPage('/schedules?state=bogus')
    await rowFor('morning-digest')
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(3)
    expect(screen.getByLabelText('State')).toHaveValue('all')
  })

  it('shows the empty state with counts when no schedule matches the state', async () => {
    serve([sched({ name: 'quiet', suspended: false })])
    renderPage('/schedules?state=failing')
    expect(await screen.findByText('No schedules match the filter')).toBeInTheDocument()
    expect(screen.getByText('0 of 1 schedule shown. Clear the state or knight filter to see them.')).toBeInTheDocument()
  })

  it('shows the empty filtered state for a knight with no schedules', async () => {
    serve()
    renderPage('/schedules?knight=nobody')
    expect(await screen.findByTestId('schedules-empty')).toHaveTextContent('No schedules match the filter')
    expect(screen.queryAllByRole('row')).toHaveLength(0)
  })

  it('filters by the table in the URL', async () => {
    serve()
    renderPage('/schedules?table=fleet-b')
    await rowFor('cluster-scan')
    expect(mockApiGet).toHaveBeenCalledWith('/api/schedules?table=fleet-b', expect.anything())
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(1)
  })

  it('has no Edit for a Git-managed schedule, and an Edit link to the form otherwise', async () => {
    serve()
    renderPage()
    const digest = await rowFor('morning-digest')
    expect(within(digest).queryByRole('link', { name: /Edit/ })).toBeNull()
    expect(within(await rowFor('weekly-report')).getByRole('link', { name: 'Edit weekly-report' }))
      .toHaveAttribute('href', '/schedules/roundtable/weekly-report/edit')
  })

  it('links to the new schedule form', async () => {
    serve([])
    renderPage()
    expect(await screen.findByRole('link', { name: /New schedule/ })).toHaveAttribute('href', '/schedules/new')
  })

  it('has Schedules and All triggers tabs, Schedules by default', async () => {
    serve([])
    renderPage()
    expect(await screen.findByRole('tab', { name: 'Schedules' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'All triggers' })).toHaveAttribute('aria-selected', 'false')
  })

  it('shows the triggers list on ?tab=triggers', async () => {
    mockApiGet.mockResolvedValue([])
    renderPage('/schedules?tab=triggers')
    expect(await screen.findByRole('tab', { name: 'All triggers' })).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByRole('heading', { name: 'Triggers' })).toBeInTheDocument()
  })

  it('shows an error banner when loading fails', async () => {
    mockApiGet.mockImplementation((url: string) => (url.startsWith('/api/schedules') ? Promise.reject(new Error('Gateway not configured')) : Promise.resolve([])))
    renderPage()
    expect(await screen.findByText(/Failed to load schedules: Gateway not configured/)).toBeInTheDocument()
  })
})

describe('SchedulesPage policy and suspension', () => {
  it('shows the concurrency policy under the cadence and what suspends a schedule', async () => {
    serve([
      sched({ name: 'capped', concurrency: { policy: 'Allow', maxActive: 3 } }),
      sched({ name: 'paused', suspended: true, suspendedBy: 'spec,annotation', concurrency: { policy: 'Forbid' } }),
      sched({ name: 'plain' }),
    ])
    renderPage()
    expect(await rowFor('capped')).toHaveTextContent('Allow, up to 3 active')
    const paused = await rowFor('paused')
    expect(within(paused).getByTestId('schedule-policy')).toHaveTextContent('Forbid')
    expect(within(paused).getByTestId('schedule-suspended-by')).toHaveTextContent('suspended by spec and annotation')
    const plain = await rowFor('plain')
    expect(within(plain).queryByTestId('schedule-policy')).toBeNull()
    expect(within(plain).queryByTestId('schedule-suspended-by')).toBeNull()
  })

  it('shows Pause all and Resume all only when a table is selected', async () => {
    serve()
    renderPage()
    await rowFor('morning-digest')
    expect(screen.queryByRole('button', { name: /Pause all/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Resume all/ })).toBeNull()
  })

  it('hides Pause all and Resume all for the none table and sends no table none', async () => {
    serve([sched({ name: 'loose-digest', table: undefined })])
    renderPage('/schedules?table=none')
    await rowFor('loose-digest')
    expect(screen.queryByRole('button', { name: /Pause all/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Resume all/ })).toBeNull()
    expect(mockApiPost).not.toHaveBeenCalled()
  })

  it('pauses every schedule of the table after a confirmation and shows the summary with failures', async () => {
    serve()
    mockApiPost.mockResolvedValue({
      table: 'fleet-a', changed: ['morning-digest'], unchanged: [], failed: [{ name: 'weekly-report', error: 'gateway timeout' }],
    })
    renderPage('/schedules?table=fleet-a')
    fireEvent.click(await screen.findByRole('button', { name: 'Pause all in fleet-a' }))
    const dialog = await screen.findByTestId('table-action-dialog')
    expect(dialog).toHaveTextContent('Suspend 2 schedules of table fleet-a? Nothing is deleted; Resume all undoes it.')
    expect(mockApiPost).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pause all' }))
    const notice = await screen.findByTestId('schedule-notice')
    expect(notice).toHaveTextContent('Paused 1, 0 already paused, 1 failed')
    expect(within(notice).getByTestId('schedule-notice-failed')).toHaveTextContent('weekly-report: gateway timeout')
    expect(mockApiPost).toHaveBeenCalledTimes(1)
    expect(mockApiPost).toHaveBeenCalledWith('/api/schedules/suspend', { table: 'fleet-a', namespace: 'roundtable' })
    expect(mockApiGet).toHaveBeenCalledWith('/api/schedules?table=fleet-a', expect.anything())
  })

  it('resumes the suspended schedules of the table and reports the unchanged ones', async () => {
    serve()
    mockApiPost.mockResolvedValue({ table: 'fleet-b', changed: [], unchanged: ['cluster-scan'], failed: [] })
    renderPage('/schedules?table=fleet-b')
    fireEvent.click(await screen.findByRole('button', { name: 'Resume all in fleet-b' }))
    fireEvent.click(within(await screen.findByTestId('table-action-dialog')).getByRole('button', { name: 'Resume all' }))
    expect(await screen.findByTestId('schedule-notice')).toHaveTextContent('Resumed 0, 1 already running, 0 failed')
    expect(mockApiPost).toHaveBeenCalledWith('/api/schedules/resume', { table: 'fleet-b', namespace: 'roundtable' })
  })

  it('sends nothing when the table action is cancelled', async () => {
    serve()
    renderPage('/schedules?table=fleet-a')
    fireEvent.click(await screen.findByRole('button', { name: 'Pause all in fleet-a' }))
    fireEvent.click(within(await screen.findByTestId('table-action-dialog')).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByTestId('table-action-dialog')).toBeNull())
    expect(mockApiPost).not.toHaveBeenCalled()
  })
})

describe('SchedulesPage mutation survivors', () => {
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

  it('labels the state filter options and the table columns', async () => {
    serve()
    renderPage()
    await rowFor('morning-digest')
    const options = within(screen.getByLabelText('State')).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['All states', 'Active', 'Suspended', 'Failing'])
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent))
      .toEqual(['Schedule', 'Target', 'Cadence', 'Next run', 'Last run', 'State', 'Actions'])
    expect(within(screen.getByLabelText('Knight')).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['All knights', 'galahad', 'gawain'])
  })

  it('names who manages a schedule', async () => {
    serve([sched({ name: 'by-api' }), sched({ name: 'by-other', managedBy: 'other' })])
    renderPage()
    const api = await rowFor('by-api')
    expect(within(api).getByText('API')).toBeInTheDocument()
    expect(within(api).queryByText('other')).toBeNull()
    const other = await rowFor('by-other')
    expect(within(other).getByText('other')).toBeInTheDocument()
    expect(within(other).queryByText('API')).toBeNull()
  })

  it('shows each last outcome and links its run for a chain target', async () => {
    const outcomes: [string][] = [['succeeded'], ['started'], ['failed'], ['lost'], ['skipped'], ['mystery']]
    serve(outcomes.map(([o], i) => sched({
      name: `o-${i}`, lastResult: { time: ago(3600_000), outcome: o, run: `run-${i}` },
    })))
    renderPage()
    for (const [i, [o]] of outcomes.entries()) {
      const row = await rowFor(`o-${i}`)
      expect(within(row).getByText(o)).toBeInTheDocument()
      expect(within(row).getByRole('link', { name: `run-${i}` })).toHaveAttribute('href', `/chains?chain=run-${i}`)
    }
  })

  it('shows no run link for a knight target or a result without a run', async () => {
    serve([
      sched({ name: 'knight-run', target: { kind: 'knight', summary: 'k', knight: 'k' }, lastResult: { time: ago(60_000), outcome: 'started', run: 'invoke-9' } }),
      sched({ name: 'no-run', lastResult: { time: ago(60_000), outcome: 'skipped', skipReason: 'Forbid: busy' } }),
    ])
    renderPage()
    const knight = await rowFor('knight-run')
    expect(within(knight).queryByText('invoke-9')).toBeNull()
    const none = await rowFor('no-run')
    expect(within(none).getByText('skipped').parentElement).toHaveAttribute('title', 'Forbid: busy')
    expect(within(none).getAllByRole('link').map((l) => l.textContent?.trim())).toEqual(['no-run', 'digest', 'Edit'])
  })

  it('titles a result with its time when nothing was skipped', async () => {
    const time = ago(60_000)
    serve([sched({ name: 'ok', lastResult: { time, outcome: 'succeeded' } })])
    renderPage()
    expect(within(await rowFor('ok')).getByText('succeeded').parentElement).toHaveAttribute('title', time)
  })

  it('shows never, or the last run time, when there is no result', async () => {
    serve([sched({ name: 'fresh' }), sched({ name: 'older', lastRunAt: ago(2 * 3600_000) })])
    renderPage()
    expect(await rowFor('fresh')).toHaveTextContent('never')
    const older = await rowFor('older')
    expect(older).toHaveTextContent('2h ago')
    expect(older).not.toHaveTextContent('never')
  })

  it('shows a dash instead of the next run when suspended or unscheduled', async () => {
    serve([
      sched({ name: 'paused', suspended: true, nextRunAt: next }),
      sched({ name: 'unscheduled' }),
      sched({ name: 'scheduled', nextRunAt: next }),
    ])
    renderPage()
    const paused = await rowFor('paused')
    expect(paused).toHaveTextContent('—')
    expect(paused).not.toHaveTextContent('in 1h')
    expect(await rowFor('unscheduled')).toHaveTextContent('—')
    const scheduled = await rowFor('scheduled')
    expect(scheduled).not.toHaveTextContent('—')
    expect(scheduled).toHaveTextContent('in 1h')
  })

  it('shows the table badge only without a table filter, and none for an untabled schedule', async () => {
    serve([sched({ name: 'tabled' }), sched({ name: 'loose', table: undefined })])
    const { unmount } = renderPage()
    expect(within(await rowFor('tabled')).getByTestId('table-badge')).toHaveTextContent('fleet-a')
    expect(within(await rowFor('loose')).getByTestId('table-badge')).toHaveTextContent('none')
    unmount()
    renderPage('/schedules?table=fleet-a')
    await rowFor('tabled')
    expect(screen.queryByTestId('table-badge')).toBeNull()
  })

  it('links the target only for a chain target with a chain', async () => {
    serve([
      sched({ name: 'linked' }),
      sched({ name: 'unlinked', managedBy: 'git', target: { kind: 'chain', summary: 'chain none' } }),
      sched({ name: 'other', managedBy: 'git', target: { kind: 'knight', summary: 'k', knight: 'k', chain: 'stray' } }),
    ])
    renderPage()
    expect(within(await rowFor('linked')).getByRole('link', { name: 'digest' })).toHaveAttribute('href', '/chains?chain=digest')
    expect(within(await rowFor('unlinked')).queryAllByRole('link').map((l) => l.textContent)).toEqual(['unlinked'])
    expect(within(await rowFor('other')).queryAllByRole('link').map((l) => l.textContent)).toEqual(['other'])
  })

  it('falls back to the cron when there is no description', async () => {
    serve([sched({ name: 'bare', description: undefined })])
    renderPage()
    expect(await rowFor('bare')).toHaveTextContent('0 7 * * 1-5')
  })

  it('shows the first empty state with the singular and plural counts', async () => {
    serve([])
    const { unmount } = renderPage()
    expect(await screen.findByText('No schedules yet')).toBeInTheDocument()
    expect(screen.queryByText('No schedules match the filter')).toBeNull()
    unmount()
    serve([sched({ name: 'one' }), sched({ name: 'two' })])
    renderPage('/schedules?state=failing')
    expect(await screen.findByText('0 of 2 schedules shown. Clear the state or knight filter to see them.')).toBeInTheDocument()
  })

  it('hides the count in the header while loading and when the first load fails', async () => {
    mockApiGet.mockImplementation(() => new Promise(() => {}))
    const { unmount } = renderPage()
    expect(screen.getByText('What runs on a cadence across the fleet')).toBeInTheDocument()
    unmount()
    mockApiGet.mockImplementation((url: string) => (url.startsWith('/api/schedules') ? Promise.reject(new Error('down')) : Promise.resolve([])))
    renderPage()
    expect(await screen.findByText(/Failed to load schedules: down/)).toBeInTheDocument()
    expect(screen.getByText('What runs on a cadence across the fleet')).toBeInTheDocument()
  })

  it('shows a spinner and no empty state while loading, and neither after a failed first load', async () => {
    mockApiGet.mockImplementation(() => new Promise(() => {}))
    const { unmount } = renderPage()
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()
    expect(screen.queryByTestId('schedules-empty')).toBeNull()
    unmount()
    mockApiGet.mockImplementation((url: string) => (url.startsWith('/api/schedules') ? Promise.reject(new Error('down')) : Promise.resolve([])))
    renderPage()
    expect(await screen.findByText(/Failed to load schedules: down/)).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull()
    expect(screen.queryByTestId('schedules-empty')).toBeNull()
  })

  it('keeps a knight from the URL selectable when it has no schedule, and lists the known knights once', async () => {
    serve()
    renderPage('/schedules?knight=ghost')
    const select = await screen.findByLabelText('Knight')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['All knights', 'ghost', 'galahad', 'gawain'])
  })

  it('shows the count next to the subtitle', async () => {
    serve([sched({ name: 'one' })])
    renderPage()
    expect(await screen.findByText('1 schedule · What runs on a cadence across the fleet')).toBeInTheDocument()
  })

  it('copes with a null schedule list', async () => {
    mockApiGet.mockImplementation((url: string) => Promise.resolve(url.startsWith('/api/schedules') ? null : []))
    renderPage()
    expect(await screen.findByText('No schedules yet')).toBeInTheDocument()
  })

  it('disables only the buttons of the row being acted on', async () => {
    serve()
    let release: (v: unknown) => void = () => {}
    mockApiPost.mockReturnValue(new Promise((r) => { release = r }))
    renderPage()
    fireEvent.click(within(await rowFor('weekly-report')).getByRole('button', { name: 'Suspend weekly-report' }))
    const busyRow = await rowFor('weekly-report')
    await waitFor(() => expect(within(busyRow).getByRole('button', { name: 'Run weekly-report now' })).toBeDisabled())
    expect(within(busyRow).getByRole('button', { name: 'Suspend weekly-report' })).toBeDisabled()
    expect(within(busyRow).getByRole('button', { name: 'Delete weekly-report' })).toBeDisabled()
    const other = await rowFor('cluster-scan')
    expect(within(other).getByRole('button', { name: 'Run cluster-scan now' })).toBeEnabled()
    expect(within(other).getByRole('button', { name: 'Resume cluster-scan' })).toBeEnabled()
    expect(within(await rowFor('morning-digest')).getByRole('button', { name: 'Suspend morning-digest' })).toBeEnabled()
    release({})
    await waitFor(() => expect(within(busyRow).getByRole('button', { name: 'Suspend weekly-report' })).toBeEnabled())
    expect(within(busyRow).getByRole('button', { name: 'Delete weekly-report' })).toBeEnabled()
  })

  it('disables the Resume and Delete buttons of the row being acted on', async () => {
    serve()
    mockApiPost.mockReturnValue(new Promise(() => {}))
    renderPage()
    fireEvent.click(within(await rowFor('cluster-scan')).getByRole('button', { name: 'Resume cluster-scan' }))
    await waitFor(async () => expect(within(await rowFor('cluster-scan')).getByRole('button', { name: 'Resume cluster-scan' })).toBeDisabled())
    expect(within(await rowFor('cluster-scan')).getByRole('button', { name: 'Delete cluster-scan' })).toBeDisabled()
    expect(within(await rowFor('weekly-report')).getByRole('button', { name: 'Delete weekly-report' })).toBeEnabled()
  })

  it('shows the error text when an action fails, or a generic text', async () => {
    serve()
    mockApiPost.mockRejectedValueOnce(new Error('boom')).mockRejectedValueOnce('plain string')
    renderPage()
    fireEvent.click(within(await rowFor('weekly-report')).getByRole('button', { name: 'Suspend weekly-report' }))
    const notice = await screen.findByTestId('schedule-notice')
    expect(notice).toHaveTextContent('boom')
    await waitFor(async () => expect(within(await rowFor('weekly-report')).getByRole('button', { name: 'Suspend weekly-report' })).toBeEnabled())
    fireEvent.click(within(await rowFor('weekly-report')).getByRole('button', { name: 'Suspend weekly-report' }))
    await waitFor(() => expect(screen.getByTestId('schedule-notice')).toHaveTextContent('Request failed'))
  })

  it('shows the notice after success and fetches the list again', async () => {
    serve()
    mockApiPost.mockResolvedValue({})
    renderPage()
    await rowFor('weekly-report')
    const before = mockApiGet.mock.calls.length
    fireEvent.click(within(await rowFor('weekly-report')).getByRole('button', { name: 'Suspend weekly-report' }))
    expect(await screen.findByTestId('schedule-notice')).toHaveTextContent(/^Suspended weekly-report$/)
    await waitFor(() => expect(mockApiGet.mock.calls.length).toBeGreaterThan(before))
  })

  it('resumes with a plain message when the gateway adds none', async () => {
    serve()
    mockApiPost.mockResolvedValue({ name: 'cluster-scan', namespace: 'roundtable', suspended: false })
    renderPage()
    fireEvent.click(within(await rowFor('cluster-scan')).getByRole('button', { name: 'Resume cluster-scan' }))
    expect(await screen.findByTestId('schedule-notice')).toHaveTextContent(/^Resumed cluster-scan$/)
  })

  it('words every answer of run now', async () => {
    const cases: [object, string][] = [
      [{ state: 'started' }, 'Started weekly-report'],
      [{ state: 'pending', run: 'r-1' }, 'Run of weekly-report requested; the operator has not started it yet (r-1)'],
      [{ state: 'pending' }, 'Run of weekly-report requested; the operator has not started it yet'],
      [{ state: 'skipped', skipReason: 'suspended' }, 'weekly-report was skipped: suspended'],
      [{ state: 'skipped' }, 'weekly-report was skipped'],
    ]
    serve()
    renderPage()
    for (const [answer, text] of cases) {
      mockApiPost.mockResolvedValueOnce(answer)
      fireEvent.click(within(await rowFor('weekly-report')).getByRole('button', { name: 'Run weekly-report now' }))
      fireEvent.click(within(await screen.findByTestId('run-now-dialog')).getByRole('button', { name: 'Run now' }))
      await waitFor(() => expect(screen.getByTestId('schedule-notice').textContent).toBe(text))
      await waitFor(() => expect(screen.queryByTestId('run-now-dialog')).toBeNull())
    }
  })

  it('describes the run now dialog by its target and says when there is no task text', async () => {
    serve()
    renderPage()
    fireEvent.click(within(await rowFor('weekly-report')).getByRole('button', { name: 'Run weekly-report now' }))
    const dialog = await screen.findByTestId('run-now-dialog')
    expect(dialog).toHaveTextContent('knight gawain')
    expect(dialog).toHaveTextContent('No task text.')
    expect(within(dialog).queryByTestId('run-now-task')).toBeNull()
    expect(dialog).toHaveTextContent('even while it is suspended')
  })

  it('copes with null triggers and ignores a trigger without task text', async () => {
    mockApiGet.mockImplementation((url: string) => {
      if (url.startsWith('/api/schedules')) return Promise.resolve({ schedules: [sched({ name: 'weekly-report' })] })
      return Promise.resolve(null)
    })
    const { unmount } = renderPage()
    fireEvent.click(within(await rowFor('weekly-report')).getByRole('button', { name: 'Run weekly-report now' }))
    expect(await screen.findByTestId('run-now-dialog')).toHaveTextContent('No task text.')
    unmount()
    mockApiGet.mockImplementation((url: string) => {
      if (url.startsWith('/api/schedules')) return Promise.resolve({ schedules: [sched({ name: 'weekly-report' })] })
      return Promise.resolve([{ name: 'weekly-report', namespace: 'roundtable', task: '' }])
    })
    renderPage()
    fireEvent.click(within(await rowFor('weekly-report')).getByRole('button', { name: 'Run weekly-report now' }))
    const dialog = await screen.findByTestId('run-now-dialog')
    expect(dialog).toHaveTextContent('No task text.')
    expect(within(dialog).queryByTestId('run-now-task')).toBeNull()
  })

  it('shows the task of the trigger with the same namespace and name only', async () => {
    mockApiGet.mockImplementation((url: string) => {
      if (url.startsWith('/api/schedules')) return Promise.resolve({ schedules: [sched({ name: 'weekly-report' })] })
      return Promise.resolve([{ name: 'weekly-report', namespace: 'other', task: 'Wrong one' }, { name: 'weekly-report', namespace: 'roundtable', task: 'Right one' }])
    })
    renderPage()
    expect(await screen.findByText('Right one')).toBeInTheDocument()
    expect(screen.queryByText('Wrong one')).toBeNull()
  })

  it('says what a delete removes, and keeps the schedule when cancelled', async () => {
    serve()
    renderPage()
    fireEvent.click(within(await rowFor('weekly-report')).getByRole('button', { name: 'Delete weekly-report' }))
    const dialog = await screen.findByTestId('delete-dialog')
    expect(dialog).toHaveTextContent('This deletes the schedule roundtable/weekly-report.')
    expect(within(dialog).queryByTestId('run-now-task')).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByTestId('delete-dialog')).toBeNull())
    expect(mockApiDelete).not.toHaveBeenCalled()
  })

  it('shows a failed delete and closes the dialog', async () => {
    serve()
    mockApiDelete.mockRejectedValue(new Error('refused'))
    renderPage()
    fireEvent.click(within(await rowFor('weekly-report')).getByRole('button', { name: 'Delete weekly-report' }))
    fireEvent.click(within(await screen.findByTestId('delete-dialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByTestId('schedule-notice')).toHaveTextContent('refused')
    await waitFor(() => expect(screen.queryByTestId('delete-dialog')).toBeNull())
  })
})

describe('SchedulesPage table actions in detail', () => {
  it('words the resume dialog and the singular count', async () => {
    serve([sched({ name: 'only', suspended: true })])
    renderPage('/schedules?table=fleet-a')
    fireEvent.click(await screen.findByRole('button', { name: 'Resume all in fleet-a' }))
    const dialog = await screen.findByTestId('table-action-dialog')
    expect(screen.getByRole('dialog', { name: 'Resume all schedules of fleet-a?' })).toBeInTheDocument()
    expect(dialog).toHaveTextContent('Resume 1 suspended schedule of table fleet-a? A schedule suspended in its Git spec stays suspended.')
  })

  it('words the pause dialog title and the singular count', async () => {
    serve([sched({ name: 'only' })])
    renderPage('/schedules?table=fleet-a')
    fireEvent.click(await screen.findByRole('button', { name: 'Pause all in fleet-a' }))
    const dialog = await screen.findByTestId('table-action-dialog')
    expect(screen.getByRole('dialog', { name: 'Pause all schedules of fleet-a?' })).toBeInTheDocument()
    expect(dialog).toHaveTextContent('Suspend 1 schedule of table fleet-a?')
  })

  it('disables a table button with nothing to do', async () => {
    serve([sched({ name: 'running' })])
    renderPage('/schedules?table=fleet-a')
    expect(await screen.findByRole('button', { name: 'Pause all in fleet-a' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Resume all in fleet-a' })).toBeDisabled()
  })

  it('disables the other table button when everything is suspended', async () => {
    serve([sched({ name: 'asleep', suspended: true })])
    renderPage('/schedules?table=fleet-a')
    expect(await screen.findByRole('button', { name: 'Resume all in fleet-a' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Pause all in fleet-a' })).toBeDisabled()
  })

  it('omits the namespace when the table spans several, and defaults missing result lists', async () => {
    serve([sched({ name: 'a' }), sched({ name: 'b', namespace: 'other' })])
    mockApiPost.mockResolvedValue({ table: 'fleet-a' })
    renderPage('/schedules?table=fleet-a')
    fireEvent.click(await screen.findByRole('button', { name: 'Pause all in fleet-a' }))
    fireEvent.click(within(await screen.findByTestId('table-action-dialog')).getByRole('button', { name: 'Pause all' }))
    const notice = await screen.findByTestId('schedule-notice')
    expect(notice).toHaveTextContent('Paused 0, 0 already paused, 0 failed')
    expect(within(notice).queryByTestId('schedule-notice-failed')).toBeNull()
    expect(mockApiPost).toHaveBeenCalledWith('/api/schedules/suspend', { table: 'fleet-a' })
  })

  it('shows a red notice when some fail, and a count of changed ones', async () => {
    serve()
    mockApiPost.mockResolvedValue({ changed: ['a', 'b'], unchanged: ['c'], failed: [{ name: 'd', error: 'nope' }] })
    renderPage('/schedules?table=fleet-a')
    fireEvent.click(await screen.findByRole('button', { name: 'Pause all in fleet-a' }))
    fireEvent.click(within(await screen.findByTestId('table-action-dialog')).getByRole('button', { name: 'Pause all' }))
    const notice = await screen.findByTestId('schedule-notice')
    expect(notice).toHaveTextContent('Paused 2, 1 already paused, 1 failed')
    await waitFor(() => expect(screen.queryByTestId('table-action-dialog')).toBeNull())
  })

  it('shows the error of a failed table action, closes the dialog and enables the buttons again', async () => {
    serve()
    mockApiPost.mockRejectedValueOnce(new Error('gateway down')).mockRejectedValueOnce(42)
    renderPage('/schedules?table=fleet-a')
    fireEvent.click(await screen.findByRole('button', { name: 'Pause all in fleet-a' }))
    fireEvent.click(within(await screen.findByTestId('table-action-dialog')).getByRole('button', { name: 'Pause all' }))
    const notice = await screen.findByTestId('schedule-notice')
    expect(notice).toHaveTextContent('gateway down')
    await waitFor(() => expect(screen.queryByTestId('table-action-dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'Pause all in fleet-a' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Pause all in fleet-a' }))
    fireEvent.click(within(await screen.findByTestId('table-action-dialog')).getByRole('button', { name: 'Pause all' }))
    await waitFor(() => expect(screen.getByTestId('schedule-notice')).toHaveTextContent('Request failed'))
  })

  it('disables the table buttons while a table action runs', async () => {
    serve()
    let release: (v: unknown) => void = () => {}
    mockApiPost.mockReturnValue(new Promise((r) => { release = r }))
    renderPage('/schedules?table=fleet-b')
    fireEvent.click(await screen.findByRole('button', { name: 'Resume all in fleet-b' }))
    fireEvent.click(within(await screen.findByTestId('table-action-dialog')).getByRole('button', { name: 'Resume all' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause all in fleet-b' })).toBeDisabled())
    release({ changed: ['cluster-scan'] })
    await waitFor(() => expect(screen.queryByTestId('table-action-dialog')).toBeNull())
  })

  it('hides the table buttons when the table has no schedules', async () => {
    serve([])
    renderPage('/schedules?table=fleet-a')
    await screen.findByTestId('schedules-empty')
    expect(screen.queryByRole('button', { name: /Pause all/ })).toBeNull()
  })
})

describe('SchedulesPage remaining behaviours', () => {
  it('words the resume dialog with the plural count', async () => {
    serve([sched({ name: 'a', suspended: true }), sched({ name: 'b', suspended: true })])
    renderPage('/schedules?table=fleet-a')
    fireEvent.click(await screen.findByRole('button', { name: 'Resume all in fleet-a' }))
    expect(await screen.findByTestId('table-action-dialog')).toHaveTextContent('Resume 2 suspended schedules of table fleet-a?')
  })

  it('lists the knights sorted and skips schedules without a knight', async () => {
    serve([
      sched({ name: 'a', target: { kind: 'knight', summary: 'knight gawain', knight: 'gawain' } }),
      sched({ name: 'b', target: { kind: 'knight', summary: 'knight galahad', knight: 'galahad' } }),
      sched({ name: 'c' }),
    ])
    renderPage()
    const select = await screen.findByLabelText('Knight')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['All knights', 'galahad', 'gawain'])
  })

  it('offers no knight filter when no schedule targets a knight', async () => {
    serve([sched({ name: 'c' })])
    renderPage()
    await screen.findByText('c')
    expect(screen.queryByLabelText('Knight')).toBeNull()
    expect(screen.getByLabelText('State')).toBeInTheDocument()
  })

  it('labels the two tabs', async () => {
    serve()
    renderPage()
    expect(await screen.findByRole('tab', { name: 'Schedules' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'All triggers' })).toBeInTheDocument()
  })

  it('opens the delete dialog for the schedule whose button was clicked', async () => {
    serve([sched({ name: 'first' }), sched({ name: 'second' })])
    renderPage()
    fireEvent.click(within(await rowFor('second')).getByRole('button', { name: 'Delete second' }))
    expect(await screen.findByTestId('delete-dialog')).toHaveTextContent('roundtable/second')
  })

  it('keeps the dialog disabled while a row action runs, then enables the buttons again after success', async () => {
    serve([sched({ name: 'other' }), sched({ name: 'target' })])
    let resolve: (v: unknown) => void = () => {}
    mockApiPost.mockImplementation(() => new Promise((r) => { resolve = r }))
    renderPage()
    fireEvent.click(within(await rowFor('target')).getByRole('button', { name: 'Run target now' }))
    const dialog = await screen.findByTestId('run-now-dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run now' }))
    await waitFor(() => expect(within(screen.getByTestId('run-now-dialog')).getByRole('button', { name: 'Cancel' })).toBeDisabled())
    expect(within(await rowFor('target')).getByRole('button', { name: 'Suspend target' })).toBeDisabled()
    expect(within(await rowFor('other')).getByRole('button', { name: 'Suspend other' })).toBeEnabled()
    resolve({ state: 'started', run: 'r1' })
    expect(await screen.findByTestId('schedule-notice')).toHaveTextContent('Started target: r1')
    await waitFor(() => expect(screen.queryByTestId('run-now-dialog')).toBeNull())
    expect(within(await rowFor('target')).getByRole('button', { name: 'Suspend target' })).toBeEnabled()
    expect(within(await rowFor('other')).getByRole('button', { name: 'Suspend other' })).toBeEnabled()
    expect(within(await rowFor('other')).getByRole('button', { name: 'Delete other' })).toBeEnabled()
  })

  it('keeps the table dialog disabled while a table action runs, then enables the buttons again after success', async () => {
    serve([sched({ name: 'a' }), sched({ name: 'b', suspended: true })])
    let resolve: (v: unknown) => void = () => {}
    mockApiPost.mockImplementation(() => new Promise((r) => { resolve = r }))
    renderPage('/schedules?table=fleet-a')
    fireEvent.click(await screen.findByRole('button', { name: 'Pause all in fleet-a' }))
    fireEvent.click(within(await screen.findByTestId('table-action-dialog')).getByRole('button', { name: 'Pause all' }))
    await waitFor(() => expect(within(screen.getByTestId('table-action-dialog')).getByRole('button', { name: 'Cancel' })).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Resume all in fleet-a' })).toBeDisabled()
    resolve({ changed: ['a'] })
    expect(await screen.findByTestId('schedule-notice')).toHaveTextContent('Paused 1')
    await waitFor(() => expect(screen.queryByTestId('table-action-dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'Pause all in fleet-a' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Resume all in fleet-a' })).toBeEnabled()
  })
})
