import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor, act } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ScheduleDetailPage, ScheduleActions, NextRuns, RunHistory, RunResultViewer, ScheduleYaml } from './ScheduleDetail'
import { apiDelete, apiGet, apiGetText, apiPost } from '../lib/api'
import type { Schedule, ScheduleRun, ScheduleRunResult } from '../lib/schedules'
import { resetPolledStore } from '../lib/polledStore'

vi.mock('../lib/api', () => ({ apiGet: vi.fn(), apiGetText: vi.fn(), apiPost: vi.fn(), apiDelete: vi.fn() }))
const mockApiGet = vi.mocked(apiGet)
const mockApiGetText = vi.mocked(apiGetText)
const mockApiPost = vi.mocked(apiPost)
const mockApiDelete = vi.mocked(apiDelete)

function sched(over: Partial<Schedule> = {}): Schedule {
  return {
    name: 'morning-digest', namespace: 'roundtable', table: 'fleet-a',
    cron: '0 7 * * 1-5', timeZone: 'Europe/Berlin', description: 'at 07:00 on Monday to Friday',
    target: { kind: 'chain', summary: 'chain digest', chain: 'digest' },
    suspended: false, nextRunAt: '2099-01-01T06:00:00Z', lastRunAt: '2026-11-25T06:00:02Z',
    lastResult: { time: '2026-11-25T06:00:02Z', outcome: 'started', run: 'digest-1' },
    managedBy: 'api', ...over,
  }
}

// Deliberately out of order: the page must show newest first.
const runs: ScheduleRun[] = [
  { run: 'digest-0', time: '2026-11-23T07:00:00Z', outcome: 'failed', durationSeconds: 31, resultAvailable: true },
  { run: 'digest-2', time: '2026-11-25T07:00:00Z', outcome: 'succeeded', durationSeconds: 212.4, costUSD: '0.41', resultAvailable: true },
  { time: '2026-11-24T07:00:00Z', outcome: 'skipped', reason: 'missed schedule time', resultAvailable: false },
]

const result: ScheduleRunResult = {
  schedule: 'morning-digest', target: 'chain', run: 'digest-2', phase: 'Succeeded',
  output: '# Digest\n\n**All quiet** today.',
}

const agentRuns: ScheduleRun[] = [
  { run: 'digest-3', time: '2026-11-26T07:00:00Z', outcome: 'succeeded', turns: 7, toolCalls: 0, resultAvailable: true },
  { run: 'digest-4', time: '2026-11-27T07:00:00Z', outcome: 'succeeded', turns: 4, resultAvailable: true },
]

const knightResult: ScheduleRunResult = {
  schedule: 'morning-digest', target: 'knight', run: 'digest-3',
  task: {
    run: 'digest-3', knight: 'galahad', status: 'Succeeded', output: 'knight said hi', model: 'sonnet', verdict: 'approved',
    prs: [
      { repo: 'o/r', number: 1, url: 'https://github.com/o/r/pull/1', action: 'opened' },
      { repo: '<b>x</b>', number: 2, url: 'javascript:alert(1)' },
    ],
  },
}

const missionResult: ScheduleRunResult = {
  schedule: 'morning-digest', target: 'mission', run: 'digest-4',
  mission: { phase: 'Failed', result: 'mission result text' },
}

const YAML = 'apiVersion: ai.roundtable.io/v1alpha1\nkind: Trigger\nmetadata:\n  name: morning-digest\n'

function nextRuns(suspended = false) {
  return {
    suspended,
    times: [1, 2, 3, 4, 5].map((d) => ({ time: `2099-01-0${d}T06:00:00Z`, local: `Mon, ${d} Jan 2099, 07:00` })),
  }
}

function mockApi(s: Schedule, extra: ScheduleRun[] = []) {
  mockApiGet.mockImplementation(async (url: string) => {
    if (url === '/api/schedules/roundtable/morning-digest') return s
    if (url.startsWith('/api/schedules/roundtable/morning-digest/runs?')) return { runs: [...runs, ...extra] }
    if (url.startsWith('/api/schedules/roundtable/morning-digest/next')) return nextRuns(s.suspended)
    if (url === '/api/schedules/roundtable/morning-digest/runs/digest-2') return result
    if (url.endsWith('/runs/digest-3')) return knightResult
    if (url.endsWith('/runs/digest-4')) return missionResult
    throw new Error(`unexpected ${url}`)
  })
  mockApiGetText.mockResolvedValue(YAML)
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/schedules/roundtable/morning-digest']}>
      <Routes>
        <Route path="/schedules/:namespace/:name" element={<ScheduleDetailPage />} />
        <Route path="/schedules" element={<div>schedules list</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  resetPolledStore()
  mockApiGet.mockReset()
  mockApiGetText.mockReset()
  mockApiPost.mockReset()
  mockApiDelete.mockReset()
})

describe('ScheduleDetailPage', () => {
  it('shows the summary and the run history newest first with outcome, duration and cost', async () => {
    mockApi(sched())
    renderPage()
    const summary = await screen.findByRole('region', { name: 'summary' })
    expect(summary).toHaveTextContent('chain digest')
    expect(summary).toHaveTextContent('at 07:00 on Monday to Friday')

    const history = await screen.findByRole('region', { name: 'run history' })
    expect(mockApiGet).toHaveBeenCalledWith('/api/schedules/roundtable/morning-digest/runs?limit=50', expect.anything())
    const rows = within(history).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent('Succeeded')
    expect(rows[0]).toHaveTextContent('3m 32s')
    expect(rows[0]).toHaveTextContent('$0.41')
    expect(rows[1]).toHaveTextContent('Skipped')
    expect(rows[1]).toHaveTextContent('missed schedule time')
    expect(within(rows[1]).queryByRole('button', { name: /View result/ })).toBeNull()
    expect(rows[2]).toHaveTextContent('Failed')
    expect(rows[2]).toHaveTextContent('31s')
    expect(rows[2]).toHaveTextContent('—')
  })

  it('links the trace of a run that has one when a trace viewer is configured', async () => {
    const traceId = '0af7651916cd43dd8448eb211c80319c'
    const withTrace = runs.map((r) => (r.run === 'digest-2' ? { ...r, traceId } : r))
    mockApiGet.mockImplementation(async (url: string) => {
      if (url === '/api/config') return { traceUrlTemplate: 'https://t.example/trace/{traceId}' }
      if (url === '/api/schedules/roundtable/morning-digest') return sched()
      if (url.startsWith('/api/schedules/roundtable/morning-digest/runs?')) return { runs: withTrace }
      throw new Error(`unexpected ${url}`)
    })
    mockApiGetText.mockResolvedValue(YAML)
    renderPage()
    const history = await screen.findByRole('region', { name: 'run history' })
    const link = await within(history).findByRole('link', { name: /View trace/ })
    expect(link).toHaveAttribute('href', `https://t.example/trace/${traceId}`)
    expect(within(history).getAllByRole('link', { name: /View trace/ })).toHaveLength(1)
  })

  it('names the run history table and scopes its headers', async () => {
    mockApi(sched())
    renderPage()
    const table = await screen.findByRole('table', { name: /run history/i })
    for (const th of within(table).getAllByRole('columnheader')) expect(th).toHaveAttribute('scope', 'col')
  })

  it('opens a run result rendered as markdown and toggles to raw text', async () => {
    mockApi(sched())
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'View result of digest-2' }))
    const viewer = await screen.findByRole('region', { name: 'run result' })
    // react-markdown is a heavy first import; give it time on a loaded CI box.
    const rendered = await within(viewer).findByTestId('result-rendered', {}, { timeout: 10000 })
    expect(mockApiGet).toHaveBeenCalledWith('/api/schedules/roundtable/morning-digest/runs/digest-2', expect.anything())
    expect(within(rendered).getByRole('heading', { name: 'Digest' })).toBeInTheDocument()
    expect(rendered.querySelector('strong')).toHaveTextContent('All quiet')

    expect(within(viewer).getByRole('button', { name: 'Rendered' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(viewer).getByRole('button', { name: 'Raw' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(within(viewer).getByRole('button', { name: 'Raw' }))
    expect(within(viewer).getByRole('button', { name: 'Raw' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(viewer).getByRole('button', { name: 'Rendered' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(viewer).queryByTestId('result-rendered')).toBeNull()
    expect(within(viewer).getByTestId('result-raw').textContent).toBe(result.output)

    fireEvent.click(within(viewer).getByRole('button', { name: 'Rendered' }))
    expect(within(viewer).getByTestId('result-rendered')).toBeInTheDocument()
  }, 20000)

  it('shows a failed run result load as an error, not as an empty result', async () => {
    mockApi(sched())
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'View result of digest-0' }))
    const viewer = await screen.findByRole('region', { name: 'run result' })
    expect(await within(viewer).findByText(/Failed to load the result: unexpected/)).toBeInTheDocument()
    expect(within(viewer).queryByText('The run produced no output.')).toBeNull()
  })

  it('shows turns and tool calls only where reported', async () => {
    mockApi(sched(), agentRuns)
    renderPage()
    const table = await screen.findByRole('table', { name: /run history/i })
    expect(within(table).getByText('7 turns · 0 tool calls')).toBeInTheDocument()
    expect(within(table).getByText('4 turns')).toBeInTheDocument()
    expect(within(table).queryByText(/4 turns ·/)).toBeNull()
  })

  it('shows a knight-target run output, status, model and PRs as text', async () => {
    mockApi(sched(), agentRuns)
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'View result of digest-3' }))
    const viewer = await screen.findByRole('region', { name: 'run result' })
    await within(viewer).findByText('Succeeded')
    expect(await within(viewer).findByText('knight said hi', {}, { timeout: 10000 })).toBeInTheDocument()
    expect(within(viewer).getByText('sonnet')).toBeInTheDocument()
    expect(within(viewer).getByText('approved')).toBeInTheDocument()
    expect(within(viewer).queryByText(/object Object/)).toBeNull()
    expect(within(viewer).getByRole('link', { name: 'o/r#1' })).toHaveAttribute('href', 'https://github.com/o/r/pull/1')
    expect(within(viewer).getByText('<b>x</b>#2')).toBeInTheDocument()
    expect(within(viewer).queryByRole('link', { name: /#2/ })).toBeNull()
    expect(viewer.querySelector('b')).toBeNull()
  }, 20000)

  it('shows a mission-target run result and its phase', async () => {
    mockApi(sched(), agentRuns)
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'View result of digest-4' }))
    const viewer = await screen.findByRole('region', { name: 'run result' })
    expect(await within(viewer).findByText('mission result text', {}, { timeout: 10000 })).toBeInTheDocument()
    expect(within(viewer).getByText('Failed')).toBeInTheDocument()
  }, 20000)

  it('shows the manifest YAML verbatim and copies it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    mockApi(sched())
    renderPage()
    fireEvent.click(await screen.findByRole('tab', { name: 'YAML' }))
    const pre = await screen.findByTestId('schedule-yaml')
    expect(mockApiGetText).toHaveBeenCalledWith('/api/schedules/roundtable/morning-digest/manifest')
    expect(pre.textContent).toBe(YAML)
    fireEvent.click(screen.getByRole('button', { name: /Copy YAML/ }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(YAML))
    expect(await screen.findByRole('button', { name: /Copied/ })).toBeInTheDocument()
  })

  it('hides Delete for a Git-managed schedule but keeps Run now and Suspend', async () => {
    mockApi(sched({ managedBy: 'git' }))
    renderPage()
    const actions = await screen.findByTestId('schedule-actions')
    expect(screen.getByText('managed in Git')).toBeInTheDocument()
    expect(within(actions).getByRole('button', { name: /Run now/ })).toBeInTheDocument()
    expect(within(actions).getByRole('button', { name: /Suspend/ })).toBeInTheDocument()
    expect(within(actions).queryByRole('button', { name: /Delete/ })).toBeNull()
    expect(within(actions).queryByRole('link', { name: /Edit/ })).toBeNull()
  })

  it('links to the edit form for a schedule that is not Git-managed', async () => {
    mockApi(sched())
    renderPage()
    const actions = await screen.findByTestId('schedule-actions')
    expect(within(actions).getByRole('link', { name: /Edit/ })).toHaveAttribute('href', '/schedules/roundtable/morning-digest/edit')
  })

  it('shows the skip reason of a run-now the gateway answers with 409', async () => {
    mockApi(sched())
    mockApiPost.mockRejectedValue(Object.assign(new Error('conflict: concurrency Forbid: run digest-1 is active'), { status: 409 }))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Run now/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(await screen.findByText(/concurrency Forbid: run digest-1 is active/)).toBeInTheDocument()
  })

  it('confirms Run now with the task before firing', async () => {
    mockApi(sched())
    mockApiPost.mockResolvedValue({ schedule: 'morning-digest', namespace: 'roundtable', run: 'digest-3', state: 'started' })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Run now/ }))
    expect(screen.getByTestId('run-now-task')).toHaveTextContent('chain digest')
    expect(mockApiPost).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(mockApiPost).toHaveBeenCalledWith('/api/schedules/roundtable/morning-digest/run', {}))
    expect(await screen.findByRole('status')).toHaveTextContent('Started run digest-3')
  })

  it('resumes a suspended schedule and shows the gateway message', async () => {
    mockApi(sched({ suspended: true }))
    mockApiPost.mockResolvedValue({ name: 'morning-digest', namespace: 'roundtable', suspended: true, suspendedBy: 'spec', message: 'spec.suspend is still true' })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Resume/ }))
    await waitFor(() => expect(mockApiPost).toHaveBeenCalledWith('/api/schedules/roundtable/morning-digest/resume', {}))
    expect(await screen.findByRole('status')).toHaveTextContent('spec.suspend is still true')
  })

  it('suspends a running schedule and shows the gateway message', async () => {
    mockApi(sched())
    mockApiPost.mockResolvedValue({ name: 'morning-digest', namespace: 'roundtable', suspended: true, suspendedBy: 'annotation', message: 'Suspended until resumed' })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Suspend/ }))
    await waitFor(() => expect(mockApiPost).toHaveBeenCalledWith('/api/schedules/roundtable/morning-digest/suspend', {}))
    expect(mockApiPost).not.toHaveBeenCalledWith(expect.stringContaining('/resume'), expect.anything())
    expect(await screen.findByRole('status')).toHaveTextContent('Suspended until resumed')
  })

  it('falls back to "Suspended" when the gateway sends no message', async () => {
    mockApi(sched())
    mockApiPost.mockResolvedValue({ name: 'morning-digest', namespace: 'roundtable', suspended: true })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Suspend/ }))
    expect(await screen.findByRole('status')).toHaveTextContent(/^Suspended$/)
  })

  it('deletes an API-managed schedule after confirmation and returns to the list', async () => {
    mockApi(sched())
    mockApiDelete.mockResolvedValue(undefined)
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Delete/ }))
    const dialogDelete = screen.getAllByRole('button', { name: 'Delete' }).at(-1)!
    fireEvent.click(dialogDelete)
    await waitFor(() => expect(mockApiDelete).toHaveBeenCalledWith('/api/schedules/roundtable/morning-digest'))
    expect(await screen.findByText('schedules list')).toBeInTheDocument()
  })
})

describe('ScheduleDetailPage policy block', () => {
  it('shows the policy, starting deadline and suspension source', async () => {
    mockApi(sched({
      suspended: true, suspendedBy: 'spec,annotation',
      concurrency: { policy: 'Forbid' }, startingDeadlineSeconds: 300,
    }))
    renderPage()
    const policy = await screen.findByRole('region', { name: 'policy' })
    expect(policy).toHaveTextContent('Forbid')
    expect(policy).toHaveTextContent('Starting deadline5m 0s')
    expect(policy).toHaveTextContent('Suspension sourcespec and annotation')
  })

  it('shows the cap in the policy and none for an unset starting deadline', async () => {
    mockApi(sched({ concurrency: { policy: 'Allow', maxActive: 2 } }))
    renderPage()
    const policy = await screen.findByRole('region', { name: 'policy' })
    expect(policy).toHaveTextContent('Allow, up to 2 active')
    expect(policy).toHaveTextContent('Starting deadlinenone')
    expect(policy).not.toHaveTextContent('Suspension source')
  })

  it('renders no policy block when the gateway omits the fields', async () => {
    mockApi(sched())
    renderPage()
    await screen.findByRole('region', { name: 'summary' })
    expect(screen.queryByRole('region', { name: 'policy' })).toBeNull()
  })
})

describe('ScheduleDetailPage: next runs', () => {
  beforeEach(() => { resetPolledStore() })

  it('lists five ticks with local and UTC time', async () => {
    mockApi(sched())
    renderPage()
    const section = await screen.findByRole('region', { name: 'next runs' })
    await waitFor(() => expect(within(section).getAllByRole('listitem')).toHaveLength(5))
    expect(within(section).getAllByRole('listitem')[0]).toHaveTextContent('Mon, 1 Jan 2099, 07:00 · 2099-01-01T06:00:00Z UTC')
    expect(within(section).queryByText(/will not fire/)).toBeNull()
    expect(mockApiGet.mock.calls.map((c) => c[0])).toContain('/api/schedules/roundtable/morning-digest/next?count=5')
  })

  it('marks a suspended schedule', async () => {
    mockApi(sched({ suspended: true }))
    renderPage()
    const section = await screen.findByRole('region', { name: 'next runs' })
    expect(within(section).getByText('suspended: these ticks will not fire')).toBeInTheDocument()
  })
})

describe('ScheduleDetailPage: opening another schedule', () => {
  const YAML_OTHER = 'apiVersion: ai.roundtable.io/v1alpha1\nkind: Trigger\nmetadata:\n  name: other\n'

  function mockTwoSchedules() {
    mockApiGet.mockImplementation(async (url: string) => {
      if (url === '/api/schedules/roundtable/morning-digest') return sched()
      if (url === '/api/schedules/roundtable/other') return sched({ name: 'other' })
      if (url.startsWith('/api/schedules/roundtable/morning-digest/runs?')) return { runs }
      if (url.startsWith('/api/schedules/roundtable/other/runs?')) return { runs: [] }
      if (url.startsWith('/api/schedules/roundtable/morning-digest/next')) return nextRuns()
      if (url.startsWith('/api/schedules/roundtable/other/next')) return nextRuns()
      if (url === '/api/schedules/roundtable/morning-digest/runs/digest-2') return result
      throw new Error(`unexpected ${url}`)
    })
  }

  // The link sits outside the route, like the command palette, so it survives navigation.
  function renderSwitching() {
    return render(
      <MemoryRouter initialEntries={['/schedules/roundtable/morning-digest']}>
        <Link to="/schedules/roundtable/other">open other</Link>
        <Routes>
          <Route path="/schedules/:namespace/:name" element={<ScheduleDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('resets the tab and the selected run when the URL changes to another schedule', async () => {
    mockTwoSchedules()
    mockApiGetText.mockResolvedValue(YAML)
    renderSwitching()
    const history = await screen.findByRole('region', { name: 'run history' })
    fireEvent.click(await within(history).findByRole('button', { name: 'View result of digest-2' }))
    await waitFor(() => expect(mockApiGet).toHaveBeenCalledWith('/api/schedules/roundtable/morning-digest/runs/digest-2', expect.anything()))

    fireEvent.click(screen.getByRole('link', { name: 'open other' }))

    await waitFor(() => expect(screen.getByRole('tab', { name: 'Run history' })).toHaveAttribute('aria-selected', 'true'))
    await waitFor(() => expect(mockApiGet).toHaveBeenCalledWith('/api/schedules/roundtable/other', expect.anything()))
    expect(mockApiGet).not.toHaveBeenCalledWith('/api/schedules/roundtable/other/runs/digest-2', expect.anything())
  })

  it('shows the other schedule YAML, not the previous manifest error, after switching', async () => {
    mockTwoSchedules()
    mockApiGetText.mockImplementation(async (url: string) => {
      if (url === '/api/schedules/roundtable/morning-digest/manifest') throw new Error('manifest unavailable')
      if (url === '/api/schedules/roundtable/other/manifest') return YAML_OTHER
      throw new Error(`unexpected ${url}`)
    })
    renderSwitching()
    await screen.findByRole('region', { name: 'run history' })
    fireEvent.click(screen.getByRole('tab', { name: 'YAML' }))
    expect(await screen.findByText(/Failed to load the manifest: manifest unavailable/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'open other' }))
    await waitFor(() => expect(mockApiGet).toHaveBeenCalledWith('/api/schedules/roundtable/other', expect.anything()))
    fireEvent.click(await screen.findByRole('tab', { name: 'YAML' }))

    expect(await screen.findByTestId('schedule-yaml')).toHaveTextContent('name: other')
    expect(screen.queryByText(/Failed to load the manifest/)).toBeNull()
  })
})

function ddFor(summary: HTMLElement, label: string): HTMLElement {
  const dt = within(summary).getByText(label, { selector: 'dt' })
  return dt.nextElementSibling as HTMLElement
}

describe('ScheduleDetailPage summary details', () => {
  it('labels the target icon with the target kind', async () => {
    for (const kind of ['chain', 'knight', 'mission']) {
      resetPolledStore()
      mockApi(sched({ target: { kind, summary: `a ${kind}` } }))
      const { unmount } = renderPage()
      const summary = await screen.findByRole('region', { name: 'summary' })
      expect(within(summary).getByLabelText(kind)).toBeInTheDocument()
      unmount()
    }
  })

  it('titles the cadence with cron and time zone and shows the description', async () => {
    mockApi(sched())
    renderPage()
    const summary = await screen.findByRole('region', { name: 'summary' })
    expect(within(summary).getByTitle('0 7 * * 1-5 (Europe/Berlin)')).toHaveTextContent('at 07:00 on Monday to Friday')
    expect(summary).not.toHaveTextContent('cron 0 7')
    expect(summary).not.toHaveTextContent('Suspended')
    expect(summary).toHaveTextContent('Active')
    expect(screen.queryByText('managed in Git')).toBeNull()
  })

  it('falls back to the cron expression without a description', async () => {
    mockApi(sched({ description: '' }))
    renderPage()
    const summary = await screen.findByRole('region', { name: 'summary' })
    expect(summary).toHaveTextContent('cron 0 7 * * 1-5 · 0 7 * * 1-5 · Europe/Berlin')
  })

  it('shows a dash for a suspended schedule next run and for a schedule that never ran', async () => {
    mockApi(sched({ suspended: true, lastRunAt: undefined, lastResult: undefined }))
    renderPage()
    const summary = await screen.findByRole('region', { name: 'summary' })
    expect(summary).toHaveTextContent('Suspended')
    expect(summary).not.toHaveTextContent('Active')
    const nextRun = ddFor(summary, 'Next run')
    const lastRun = ddFor(summary, 'Last run')
    expect(nextRun).toHaveTextContent(/^—$/)
    expect(nextRun.getAttribute('title')).toBeTruthy()
    expect(lastRun).toHaveTextContent(/^—$/)
    expect(lastRun).toHaveAttribute('title', '')
    expect(within(lastRun).queryByText(/Started|Succeeded/)).toBeNull()
  })

  it('shows a title, a relative time and the outcome of the last run', async () => {
    mockApi(sched())
    renderPage()
    const summary = await screen.findByRole('region', { name: 'summary' })
    const nextRun = ddFor(summary, 'Next run')
    const lastRun = ddFor(summary, 'Last run')
    expect(nextRun.getAttribute('title')).toBeTruthy()
    expect(nextRun).toHaveTextContent(/^in /)
    expect(lastRun.getAttribute('title')).toBeTruthy()
    expect(lastRun).toHaveTextContent('ago')
    expect(lastRun).toHaveTextContent('Started')
  })

  it('shows the policy block for a starting deadline alone, and a dash for an empty policy', async () => {
    mockApi(sched({ startingDeadlineSeconds: 0 }))
    renderPage()
    const policy = await screen.findByRole('region', { name: 'policy' })
    expect(policy).toHaveTextContent('Policy—')
    expect(policy).toHaveTextContent('Starting deadline')
  })

  it('shows the policy block for a concurrency policy alone', async () => {
    mockApi(sched({ concurrency: { policy: 'Replace' } }))
    renderPage()
    const policy = await screen.findByRole('region', { name: 'policy' })
    expect(policy).toHaveTextContent('PolicyReplace')
    expect(policy).toHaveTextContent('Starting deadlinenone')
  })

  it('shows the policy block for a suspension source alone', async () => {
    mockApi(sched({ suspended: true, suspendedBy: 'annotation' }))
    renderPage()
    const policy = await screen.findByRole('region', { name: 'policy' })
    expect(policy).toHaveTextContent('Suspension sourceannotation')
  })
})

describe('ScheduleActions', () => {
  function setup(over: Partial<Schedule> = {}) {
    const onChanged = vi.fn()
    const onDeleted = vi.fn()
    render(
      <MemoryRouter>
        <ScheduleActions s={sched(over)} onChanged={onChanged} onDeleted={onDeleted} />
      </MemoryRouter>,
    )
    return { onChanged, onDeleted }
  }
  const runConfirm = () => fireEvent.click(screen.getByRole('button', { name: 'Run' }))

  it('opens a titled run confirmation and cancel closes it without posting', () => {
    setup()
    expect(screen.queryByText('Run morning-digest now?')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Run now/ }))
    expect(screen.getByText('Run morning-digest now?')).toBeInTheDocument()
    expect(screen.getByTestId('run-now-task')).toHaveTextContent('chain digest')
    expect(within(screen.getByTestId('run-now-task')).getByLabelText('chain')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Run morning-digest now?')).toBeNull()
    expect(mockApiPost).not.toHaveBeenCalled()
  })

  it('opens a titled delete confirmation and cancel closes it without deleting', () => {
    setup()
    expect(screen.queryByText('Delete morning-digest?')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }))
    expect(screen.getByText('Delete morning-digest?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Delete morning-digest?')).toBeNull()
    expect(mockApiDelete).not.toHaveBeenCalled()
  })

  it('does not show the run dialog while the delete dialog is open and vice versa', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }))
    expect(screen.queryByText('Run morning-digest now?')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: /Run now/ }))
    expect(screen.queryByText('Delete morning-digest?')).toBeNull()
  })

  it('shows no message and no error before anything happened', () => {
    setup()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('calls onChanged, closes the dialog and re-enables the buttons after a run', async () => {
    let release!: (v: unknown) => void
    mockApiPost.mockReturnValue(new Promise((r) => { release = r }))
    const { onChanged } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Run now/ }))
    runConfirm()
    await waitFor(() => expect(screen.getByRole('button', { name: /Run now/ })).toBeDisabled())
    expect(screen.getByRole('button', { name: /Suspend/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Delete/ })).toBeDisabled()
    expect(onChanged).not.toHaveBeenCalled()
    release({ state: 'started', run: 'r-1' })
    expect(await screen.findByRole('status')).toHaveTextContent('Started run r-1')
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Run morning-digest now?')).toBeNull()
    expect(screen.getByRole('button', { name: /Run now/ })).toBeEnabled()
    expect(screen.getByRole('button', { name: /Suspend/ })).toBeEnabled()
    expect(screen.getByRole('button', { name: /Delete/ })).toBeEnabled()
  })

  it.each([
    [{ state: 'started' }, 'Run started'],
    [{ state: 'pending' }, 'Run requested; the operator has not started it yet'],
    [{ state: 'skipped', skipReason: 'concurrency Forbid' }, 'Run skipped: concurrency Forbid'],
    [{ state: 'skipped' }, 'Run skipped'],
  ])('describes the run-now answer %j', async (answer, text) => {
    mockApiPost.mockResolvedValue(answer)
    setup()
    fireEvent.click(screen.getByRole('button', { name: /Run now/ }))
    runConfirm()
    expect(await screen.findByRole('status')).toHaveTextContent(new RegExp(`^${text.replace(/[;]/g, '\\$&')}$`))
  })

  it('shows "Resumed" when a resume gets no message, and "Suspended" only for a suspended answer', async () => {
    mockApiPost.mockResolvedValue({ suspended: false })
    const { onChanged } = setup({ suspended: true })
    fireEvent.click(screen.getByRole('button', { name: /Resume/ }))
    expect(await screen.findByRole('status')).toHaveTextContent(/^Resumed$/)
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it('shows a generic error for a run that fails without a message, keeps onChanged unused and clears the dialog', async () => {
    mockApiPost.mockRejectedValue('boom')
    const { onChanged } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Run now/ }))
    runConfirm()
    expect(await screen.findByText('Request failed')).toBeInTheDocument()
    expect(onChanged).not.toHaveBeenCalled()
    expect(screen.queryByText('Run morning-digest now?')).toBeNull()
    expect(screen.getByRole('button', { name: /Run now/ })).toBeEnabled()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('clears an earlier error and message when the next action starts', async () => {
    mockApiPost.mockRejectedValueOnce(new Error('first failed')).mockResolvedValueOnce({ suspended: true, message: 'second ok' })
    setup()
    fireEvent.click(screen.getByRole('button', { name: /Suspend/ }))
    expect(await screen.findByText('first failed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Suspend/ }))
    expect(await screen.findByRole('status')).toHaveTextContent('second ok')
    expect(screen.queryByText('first failed')).toBeNull()
  })

  it('deletes: disables the buttons while pending, then closes the dialog and calls onDeleted', async () => {
    let release!: () => void
    mockApiDelete.mockReturnValue(new Promise<void>((r) => { release = r }))
    const { onDeleted } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!)
    await waitFor(() => expect(screen.getByRole('button', { name: /Run now/ })).toBeDisabled())
    expect(onDeleted).not.toHaveBeenCalled()
    release()
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Delete morning-digest?')).toBeNull()
    expect(screen.getByRole('button', { name: /Run now/ })).toBeEnabled()
  })

  it('shows the delete error, closes the dialog, re-enables the buttons and does not call onDeleted', async () => {
    mockApiDelete.mockRejectedValue(new Error('conflict: managed in git'))
    const { onDeleted } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!)
    expect(await screen.findByText('conflict: managed in git')).toBeInTheDocument()
    expect(onDeleted).not.toHaveBeenCalled()
    expect(screen.queryByText('Delete morning-digest?')).toBeNull()
    expect(screen.getByRole('button', { name: /Run now/ })).toBeEnabled()
  })

  it('falls back to "Delete failed" for a non-Error rejection', async () => {
    mockApiDelete.mockRejectedValue('nope')
    setup()
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!)
    expect(await screen.findByText('Delete failed')).toBeInTheDocument()
  })
})

describe('NextRuns', () => {
  const url = '/api/schedules/roundtable/morning-digest/next?count=5'

  it('shows suspended when only the gateway says so, and not when neither does', async () => {
    mockApiGet.mockResolvedValue({ suspended: true, times: [] })
    const { unmount } = render(<NextRuns namespace="roundtable" name="morning-digest" suspended={false} />)
    expect(await screen.findByText('suspended: these ticks will not fire')).toBeInTheDocument()
    unmount()
    resetPolledStore()
    mockApiGet.mockResolvedValue({ suspended: false, times: [] })
    render(<NextRuns namespace="roundtable" name="morning-digest" suspended={false} />)
    await screen.findByText('No upcoming runs.')
    expect(screen.queryByText(/will not fire/)).toBeNull()
    expect(mockApiGet).toHaveBeenCalledWith(url, expect.anything())
  })

  it('shows suspended from the page flag even when the gateway disagrees', async () => {
    mockApiGet.mockResolvedValue({ suspended: false, times: [] })
    render(<NextRuns namespace="roundtable" name="morning-digest" suspended />)
    expect(await screen.findByText('suspended: these ticks will not fire')).toBeInTheDocument()
  })

  it('shows an unavailable note and no empty note on error', async () => {
    mockApiGet.mockRejectedValue(new Error('gateway down'))
    render(<NextRuns namespace="roundtable" name="morning-digest" suspended={false} />)
    expect(await screen.findByText('Next runs unavailable: gateway down')).toBeInTheDocument()
    expect(screen.queryByText('No upcoming runs.')).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('shows neither the empty note nor a list before the data arrives', () => {
    mockApiGet.mockReturnValue(new Promise(() => {}))
    render(<NextRuns namespace="roundtable" name="morning-digest" suspended={false} />)
    expect(screen.queryByText('No upcoming runs.')).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('shows no empty note when there are ticks', async () => {
    mockApiGet.mockResolvedValue(nextRuns())
    render(<NextRuns namespace="roundtable" name="morning-digest" suspended={false} />)
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(5))
    expect(screen.queryByText('No upcoming runs.')).toBeNull()
  })

  it('shows a single tick as a list', async () => {
    mockApiGet.mockResolvedValue({ suspended: false, times: [{ time: '2099-01-01T06:00:00Z', local: 'L1' }] })
    render(<NextRuns namespace="roundtable" name="morning-digest" suspended={false} />)
    expect(await screen.findAllByRole('listitem')).toHaveLength(1)
  })
})

describe('RunHistory states and rows', () => {
  const props = { namespace: 'roundtable', name: 'morning-digest', selected: null, onSelect: () => {} }

  it('shows the error banner instead of the table', async () => {
    mockApiGet.mockRejectedValue(new Error('kaput'))
    render(<MemoryRouter><RunHistory {...props} /></MemoryRouter>)
    expect(await screen.findByText(/Failed to load run history: kaput/)).toBeInTheDocument()
    expect(screen.queryByText('No runs yet')).toBeNull()
  })

  it('shows a spinner while loading and neither empty state nor table', () => {
    mockApiGet.mockReturnValue(new Promise(() => {}))
    render(<MemoryRouter><RunHistory {...props} /></MemoryRouter>)
    expect(screen.queryByText('No runs yet')).toBeNull()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('shows the empty state when there are no runs', async () => {
    mockApiGet.mockResolvedValue({ runs: [] })
    render(<MemoryRouter><RunHistory {...props} /></MemoryRouter>)
    expect(await screen.findByText('No runs yet')).toBeInTheDocument()
    expect(screen.getByText('Runs appear here once the schedule fires or is run now.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('shows the column headers in order', async () => {
    mockApiGet.mockResolvedValue({ runs })
    render(<MemoryRouter><RunHistory {...props} /></MemoryRouter>)
    const table = await screen.findByRole('table', { name: /run history/i })
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Time', 'Outcome', 'Duration', 'Cost', 'Turns / tool calls', 'Result'])
  })

  it('shows time with a title and relative time, and dashes for missing turns', async () => {
    mockApiGet.mockResolvedValue({ runs: [runs[0]] })
    render(<MemoryRouter><RunHistory {...props} /></MemoryRouter>)
    const table = await screen.findByRole('table', { name: /run history/i })
    const row = within(table).getAllByRole('row')[1]
    const cells = within(row).getAllByRole('cell')
    expect(cells[0].getAttribute('title')).toBeTruthy()
    expect(cells[0]).toHaveTextContent(/\(.+ago\)/)
    expect(cells[4]).toHaveTextContent(/^—$/)
    expect(cells[5]).toHaveTextContent('View')
  })

  it('shows an empty title for a run without a time', async () => {
    mockApiGet.mockResolvedValue({ runs: [{ outcome: 'lost', resultAvailable: false }] })
    render(<MemoryRouter><RunHistory {...props} /></MemoryRouter>)
    const table = await screen.findByRole('table', { name: /run history/i })
    const cells = within(within(table).getAllByRole('row')[1]).getAllByRole('cell')
    expect(cells[0]).toHaveAttribute('title', '')
    expect(cells[5]).toHaveTextContent(/^—$/)
  })

  it('hides View for a run with a result but no run id, and for a run id without a result', async () => {
    mockApiGet.mockResolvedValue({ runs: [
      { time: '2026-11-25T07:00:00Z', outcome: 'succeeded', resultAvailable: true },
      { run: 'r-x', time: '2026-11-24T07:00:00Z', outcome: 'succeeded', resultAvailable: false },
    ] })
    render(<MemoryRouter><RunHistory {...props} /></MemoryRouter>)
    await screen.findByRole('table', { name: /run history/i })
    expect(screen.queryByRole('button', { name: /View result/ })).toBeNull()
  })

  it('calls onSelect with the run id', async () => {
    const onSelect = vi.fn()
    mockApiGet.mockResolvedValue({ runs })
    render(<MemoryRouter><RunHistory {...props} onSelect={onSelect} /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'View result of digest-0' }))
    expect(onSelect).toHaveBeenCalledWith('digest-0')
  })

  it('renders every row even when runs share a time and have no id', async () => {
    mockApiGet.mockResolvedValue({ runs: [
      { time: '2026-11-25T07:00:00Z', outcome: 'skipped', reason: 'one' },
      { time: '2026-11-25T07:00:00Z', outcome: 'skipped', reason: 'two' },
    ] })
    render(<MemoryRouter><RunHistory {...props} /></MemoryRouter>)
    const table = await screen.findByRole('table', { name: /run history/i })
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(table).toHaveTextContent('one')
    expect(table).toHaveTextContent('two')
  })

  it('strips terminal escape codes from a run reason', async () => {
    mockApiGet.mockResolvedValue({ runs: [{ run: 'a', time: '2026-11-25T07:00:00Z', outcome: 'skipped', reason: '\u001b[31mmissed\u001b[0m\u0007 window' }] })
    render(<MemoryRouter><RunHistory {...props} /></MemoryRouter>)
    const table = await screen.findByRole('table', { name: /run history/i })
    const cell = within(within(table).getAllByRole('row')[1]).getAllByRole('cell')[1]
    expect(cell).toHaveTextContent('missed window')
    expect(cell.textContent).not.toMatch(/[\u001b\u0007]|\[31m/)
  })

  it('shows no reason text for a run without one', async () => {
    mockApiGet.mockResolvedValue({ runs: [{ run: 'a', time: '2026-11-25T07:00:00Z', outcome: 'succeeded' }] })
    render(<MemoryRouter><RunHistory {...props} /></MemoryRouter>)
    const table = await screen.findByRole('table', { name: /run history/i })
    const cell = within(within(table).getAllByRole('row')[1]).getAllByRole('cell')[1]
    expect(cell.textContent).toBe('Succeeded')
  })
})

describe('RunResultViewer', () => {
  const view = (run = 'digest-2') => render(<MemoryRouter><RunResultViewer namespace="roundtable" name="morning-digest" run={run} onClose={() => {}} /></MemoryRouter>)

  it('shows only a spinner while loading', () => {
    mockApiGet.mockReturnValue(new Promise(() => {}))
    view()
    const v = screen.getByRole('region', { name: 'run result' })
    expect(v).not.toHaveTextContent('The run produced no output.')
    expect(within(v).queryByRole('alert')).toBeNull()
    expect(within(v).queryByTestId('result-rendered')).toBeNull()
  })

  it('shows the error and no spinner-driven empty note when the load fails', async () => {
    mockApiGet.mockRejectedValue(new Error('gone'))
    view()
    expect(await screen.findByText('Failed to load the result: gone')).toBeInTheDocument()
  })

  it('shows the empty note for a result without output', async () => {
    mockApiGet.mockResolvedValue({ schedule: 's', target: 'chain', run: 'digest-2', phase: 'Succeeded' })
    view()
    expect(await screen.findByText('The run produced no output.')).toBeInTheDocument()
    expect(screen.queryByTestId('result-raw')).toBeNull()
    expect(screen.queryByTestId('result-rendered')).toBeNull()
  })

  it('does not show the empty note when there is output', async () => {
    mockApiGet.mockResolvedValue({ ...result, output: 'plain' })
    view()
    await screen.findByTestId('result-rendered', {}, { timeout: 10000 })
    expect(screen.queryByText('The run produced no output.')).toBeNull()
  }, 20000)

  it('shows the truncation notice for truncated output, a truncated step, and not otherwise', async () => {
    mockApiGet.mockResolvedValue({ ...result, outputTruncated: true })
    const a = view()
    expect(await screen.findByText('The output was truncated by the gateway.')).toBeInTheDocument()
    a.unmount()
    resetPolledStore()
    mockApiGet.mockResolvedValue({ ...result, steps: [{ name: 'a', outputTruncated: false }, { name: 'b', outputTruncated: true }] })
    const b = view()
    expect(await screen.findByText('The output was truncated by the gateway.')).toBeInTheDocument()
    b.unmount()
    resetPolledStore()
    mockApiGet.mockResolvedValue({ ...result, steps: [{ name: 'a', outputTruncated: false }, { name: 'b' }] })
    view()
    await screen.findByTestId('result-rendered', {}, { timeout: 10000 })
    expect(screen.queryByText('The output was truncated by the gateway.')).toBeNull()
  }, 30000)

  it('shows the truncation notice when the first of several steps is truncated', async () => {
    mockApiGet.mockResolvedValue({ ...result, steps: [{ name: 'a', outputTruncated: true }, { name: 'b' }] })
    view()
    expect(await screen.findByText('The output was truncated by the gateway.')).toBeInTheDocument()
  })

  it('shows the run id, the outcome and the close button, and closes', async () => {
    const onClose = vi.fn()
    mockApiGet.mockResolvedValue(result)
    render(<MemoryRouter><RunResultViewer namespace="roundtable" name="morning-digest" run="digest-2" onClose={onClose} /></MemoryRouter>)
    const v = screen.getByRole('region', { name: 'run result' })
    expect(v).toHaveTextContent('Result of digest-2')
    expect(within(v).queryByText('Succeeded')).toBeNull()
    expect(await within(v).findByText('Succeeded')).toBeInTheDocument()
    fireEvent.click(within(v).getByRole('button', { name: 'Close result' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows task details for a task with only a model, only a verdict or only PRs, and none for an empty task', async () => {
    mockApiGet.mockResolvedValue({ target: 'knight', run: 'x', task: { model: 'opus' } })
    const a = view()
    expect(await screen.findByText('opus')).toBeInTheDocument()
    expect(screen.queryByText('Verdict:')).toBeNull()
    expect(screen.queryByText('PRs:')).toBeNull()
    a.unmount()

    resetPolledStore()
    mockApiGet.mockResolvedValue({ target: 'knight', run: 'x', task: { verdict: 'rejected' } })
    const b = view()
    expect(await screen.findByText('rejected')).toBeInTheDocument()
    expect(screen.queryByText('Model:')).toBeNull()
    b.unmount()

    resetPolledStore()
    mockApiGet.mockResolvedValue({ target: 'knight', run: 'x', task: { prs: [{ repo: 'o/r', number: 3 }, { url: 'https://github.com/o/r/pull/4' }, {}] } })
    const c = view()
    expect(await screen.findByText('o/r#3')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'https://github.com/o/r/pull/4' })).toBeInTheDocument()
    expect(screen.getByText('pull request')).toBeInTheDocument()
    expect(screen.queryByText('Model:')).toBeNull()
    c.unmount()

    resetPolledStore()
    mockApiGet.mockResolvedValue({ target: 'knight', run: 'x', task: { status: 'Succeeded', prs: [] } })
    view()
    await screen.findByText('The run produced no output.')
    expect(screen.queryByRole('term')).toBeNull()
    expect(screen.queryByText('PRs:')).toBeNull()
  })

  it('shows no task details for a task with no prs field and nothing else', async () => {
    mockApiGet.mockResolvedValue({ target: 'knight', run: 'x', task: { status: 'Succeeded' } })
    view()
    await screen.findByText('The run produced no output.')
    expect(screen.queryByText('Model:')).toBeNull()
  })

  it('marks the active format button as pressed', async () => {
    mockApiGet.mockResolvedValue(result)
    view()
    expect(screen.getByRole('button', { name: 'Rendered' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Raw' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Raw' }))
    expect(screen.getByRole('button', { name: 'Rendered' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Raw' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('ScheduleYaml', () => {
  it('shows a spinner, then the YAML, and never the error', async () => {
    mockApiGetText.mockResolvedValue(YAML)
    render(<ScheduleYaml namespace="roundtable" name="morning-digest" />)
    expect(screen.queryByTestId('schedule-yaml')).toBeNull()
    expect(await screen.findByTestId('schedule-yaml')).toHaveTextContent('name: morning-digest')
    expect(screen.queryByText(/Failed to load the manifest/)).toBeNull()
    expect(screen.getByRole('region', { name: 'yaml' })).toBeInTheDocument()
  })

  it('shows an empty manifest as an empty block, not a spinner', async () => {
    mockApiGetText.mockResolvedValue('')
    render(<ScheduleYaml namespace="roundtable" name="morning-digest" />)
    expect(await screen.findByTestId('schedule-yaml')).toHaveTextContent(/^$/)
  })

  it('names the manifest failure for a non-Error rejection', async () => {
    mockApiGetText.mockRejectedValue('x')
    render(<ScheduleYaml namespace="roundtable" name="morning-digest" />)
    expect(await screen.findByText(/Failed to load the manifest: Failed to load the manifest/)).toBeInTheDocument()
  })

  it('refetches when the schedule changes and ignores a late answer for the old one', async () => {
    let releaseOld!: (v: string) => void
    mockApiGetText.mockImplementation((url: string) => url.includes('/old/')
      ? new Promise<string>((r) => { releaseOld = r })
      : Promise.resolve('name: new'))
    const { rerender } = render(<ScheduleYaml namespace="roundtable" name="old" />)
    rerender(<ScheduleYaml namespace="roundtable" name="new" />)
    expect(await screen.findByTestId('schedule-yaml')).toHaveTextContent('name: new')
    releaseOld('name: old')
    await act(async () => { await Promise.resolve() })
    expect(screen.getByTestId('schedule-yaml')).toHaveTextContent('name: new')
    expect(mockApiGetText).toHaveBeenCalledTimes(2)
  })

  it('refetches when only the namespace changes', async () => {
    mockApiGetText.mockResolvedValue(YAML)
    const { rerender } = render(<ScheduleYaml namespace="a" name="n" />)
    await screen.findByTestId('schedule-yaml')
    rerender(<ScheduleYaml namespace="b" name="n" />)
    await waitFor(() => expect(mockApiGetText).toHaveBeenCalledTimes(2))
  })
})

describe('ScheduleDetailPage states and tabs', () => {
  it('writes the tab id of Run history to the ?tab= URL parameter', async () => {
    mockApi(sched())
    function Where() { return <div data-testid="where">{useLocation().search}</div> }
    render(
      <MemoryRouter initialEntries={['/schedules/roundtable/morning-digest?tab=yaml']}>
        <Where />
        <Routes>
          <Route path="/schedules/:namespace/:name" element={<ScheduleDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('tab', { name: 'Run history' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('tab=runs'))
  })

  it('shows the load error and no summary, spinner or tabs', async () => {
    mockApiGet.mockRejectedValue(new Error('no such schedule'))
    renderPage()
    expect(await screen.findByText(/Failed to load schedule: no such schedule/)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'summary' })).toBeNull()
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('has the run history tab selected first and the run result panel only after View', async () => {
    mockApi(sched())
    renderPage()
    await screen.findByRole('region', { name: 'run history' })
    expect(screen.getByRole('tab', { name: 'Run history' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('region', { name: 'yaml' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'run result' })).toBeNull()
  })

  it('opens the run result for the viewed run and closes it again', async () => {
    mockApi(sched())
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'View result of digest-2' }))
    const history = await screen.findByRole('region', { name: 'run history' })
    const rows = within(history).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(3)
    fireEvent.click(await screen.findByRole('button', { name: 'Close result' }))
    expect(screen.queryByRole('region', { name: 'run result' })).toBeNull()
    expect(within(history).getAllByRole('row').slice(1)).toHaveLength(3)
  })

  it('refreshes the schedule after an action succeeds', async () => {
    mockApi(sched())
    mockApiPost.mockResolvedValue({ suspended: true, message: 'ok' })
    renderPage()
    await screen.findByRole('region', { name: 'summary' })
    const before = mockApiGet.mock.calls.filter((c) => c[0] === '/api/schedules/roundtable/morning-digest').length
    fireEvent.click(screen.getByRole('button', { name: /Suspend/ }))
    await screen.findByRole('status')
    await waitFor(() => expect(mockApiGet.mock.calls.filter((c) => c[0] === '/api/schedules/roundtable/morning-digest').length).toBeGreaterThan(before))
  })
})

describe('ScheduleDetail: states the mutation run found unchecked', () => {
  const runProps = { namespace: 'roundtable', name: 'morning-digest', selected: null, onSelect: () => {} }
  const spinner = () => screen.queryByRole('status', { name: 'Loading' })

  it('shows the empty state, not a spinner, when the run history answer is null', async () => {
    mockApiGet.mockResolvedValue(null)
    render(<MemoryRouter><RunHistory {...runProps} /></MemoryRouter>)
    expect(await screen.findByText('No runs yet')).toBeInTheDocument()
    expect(spinner()).toBeNull()
  })

  it('shows the empty state when the run history answer has no runs field', async () => {
    mockApiGet.mockResolvedValue({})
    render(<MemoryRouter><RunHistory {...runProps} /></MemoryRouter>)
    expect(await screen.findByText('No runs yet')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('shows a spinner only while the schedule is loading', async () => {
    mockApiGet.mockReturnValue(new Promise(() => {}))
    renderPage()
    expect(spinner()).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'summary' })).toBeNull()
  })

  it('shows no spinner once the schedule and its run history have loaded', async () => {
    mockApi(sched())
    renderPage()
    await screen.findByRole('region', { name: 'summary' })
    await screen.findByRole('table', { name: /run history/i })
    expect(spinner()).toBeNull()
  })

  it('shows no spinner when the schedule answer is null', async () => {
    mockApiGet.mockResolvedValue(null)
    renderPage()
    await waitFor(() => expect(mockApiGet).toHaveBeenCalled())
    await act(async () => { await Promise.resolve() })
    expect(spinner()).toBeNull()
    expect(screen.queryByRole('region', { name: 'summary' })).toBeNull()
  })

  it('shows no spinner on a schedule load error', async () => {
    mockApiGet.mockRejectedValue(new Error('no such schedule'))
    renderPage()
    expect(await screen.findByText(/Failed to load schedule: no such schedule/)).toBeInTheDocument()
    expect(spinner()).toBeNull()
  })

  it('shows the next-run tooltip as empty when the schedule has no next run', async () => {
    mockApi(sched({ nextRunAt: undefined }))
    renderPage()
    const label = await screen.findByText('Next run')
    expect(label.nextElementSibling).toHaveAttribute('title', '')
  })

  it('shows a spinner only while the run result is loading, and none after it loads or fails', async () => {
    mockApiGet.mockResolvedValue(result)
    const { unmount } = render(<MemoryRouter><RunResultViewer namespace="roundtable" name="morning-digest" run="digest-2" onClose={() => {}} /></MemoryRouter>)
    expect(await screen.findByTestId('result-rendered')).toBeInTheDocument()
    expect(spinner()).toBeNull()
    unmount()

    mockApiGet.mockRejectedValue(new Error('gone'))
    render(<MemoryRouter><RunResultViewer namespace="roundtable" name="morning-digest" run="digest-2" onClose={() => {}} /></MemoryRouter>)
    expect(await screen.findByText('Failed to load the result: gone')).toBeInTheDocument()
    expect(spinner()).toBeNull()
  })

  it('shows no task details block for a task with nothing to show', async () => {
    mockApiGet.mockResolvedValue({ target: 'knight', run: 'x', task: {} })
    render(<MemoryRouter><RunResultViewer namespace="roundtable" name="morning-digest" run="x" onClose={() => {}} /></MemoryRouter>)
    await screen.findByText('The run produced no output.')
    expect(screen.queryByLabelText('task details')).toBeNull()
  })

  it('drops the previous manifest while the next one loads', async () => {
    mockApiGetText.mockImplementation((url: string) => url.includes('/old/') ? Promise.resolve(YAML) : new Promise<string>(() => {}))
    const { rerender } = render(<ScheduleYaml namespace="roundtable" name="old" />)
    expect(await screen.findByTestId('schedule-yaml')).toHaveTextContent('name: morning-digest')
    rerender(<ScheduleYaml namespace="roundtable" name="new" />)
    expect(screen.queryByTestId('schedule-yaml')).toBeNull()
    expect(spinner()).toBeInTheDocument()
  })

  it('ignores a late manifest failure for the schedule it no longer shows', async () => {
    let failOld!: (e: Error) => void
    mockApiGetText.mockImplementation((url: string) => url.includes('/old/')
      ? new Promise<string>((_, reject) => { failOld = reject })
      : Promise.resolve('name: new'))
    const { rerender } = render(<ScheduleYaml namespace="roundtable" name="old" />)
    rerender(<ScheduleYaml namespace="roundtable" name="new" />)
    expect(await screen.findByTestId('schedule-yaml')).toHaveTextContent('name: new')
    failOld(new Error('late'))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByText(/Failed to load the manifest/)).toBeNull()
    expect(screen.getByTestId('schedule-yaml')).toHaveTextContent('name: new')
  })

  it('clears an earlier action error while the next action is still pending', async () => {
    let release!: (v: unknown) => void
    mockApiPost.mockRejectedValueOnce(new Error('first failed')).mockReturnValueOnce(new Promise((r) => { release = r }))
    render(<MemoryRouter><ScheduleActions s={sched()} onChanged={() => {}} onDeleted={() => {}} /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: /Suspend/ }))
    expect(await screen.findByText('first failed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Suspend/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Run now/ })).toBeDisabled())
    expect(screen.queryByRole('alert')).toBeNull()
    release({ suspended: true, message: 'done' })
    expect(await screen.findByRole('status')).toHaveTextContent('done')
  })

  it('clears an earlier delete error while the next delete is still pending', async () => {
    let release!: () => void
    mockApiDelete.mockRejectedValueOnce(new Error('conflict')).mockReturnValueOnce(new Promise<void>((r) => { release = r }))
    render(<MemoryRouter><ScheduleActions s={sched()} onChanged={() => {}} onDeleted={() => {}} /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!)
    expect(await screen.findByText('conflict')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!)
    await waitFor(() => expect(screen.getByRole('button', { name: /Run now/ })).toBeDisabled())
    expect(screen.queryByRole('alert')).toBeNull()
    release()
    await waitFor(() => expect(screen.getByRole('button', { name: /Run now/ })).toBeEnabled())
  })
})
