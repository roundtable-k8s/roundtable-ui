import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { ScheduleFormPage, NextRunsPreview } from './ScheduleForm'
import { apiGet, apiPost, apiPut, ApiError } from '../lib/api'
import type { CardEntry } from '../lib/cards'
import knightJson from '../lib/__fixtures__/schedule-manifests/knight.json?raw'
import knightYaml from '../lib/__fixtures__/schedule-manifests/knight.yaml?raw'

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>()
  return { ApiError: actual.ApiError, apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn() }
})
vi.mock('../hooks/useTables', () => ({ useTables: () => ['fleet-a', 'fleet-b'] }))
const card = (table: string, knight: string) => ({ table, knight, card: { skills: [], roundtable: {} }, live: true, stats: null }) as CardEntry
vi.mock('../hooks/useCards', () => ({
  useCards: () => ({
    cards: new Map([['fleet-a.galahad', card('fleet-a', 'galahad')], ['fleet-b.percival', card('fleet-b', 'percival')]]),
    loading: false, unavailable: false,
  }),
}))

const mockGet = vi.mocked(apiGet)
const mockPost = vi.mocked(apiPost)
const mockPut = vi.mocked(apiPut)

function serve(managedBy = 'api') {
  mockGet.mockImplementation((url: string) => {
    if (url === '/api/config') return Promise.resolve({ fleetPrefix: 'fleet', namespace: 'roundtable' })
    if (url.startsWith('/api/chains')) return Promise.resolve([{ name: 'daily-digest', roundTableRef: 'fleet-a' }, { name: 'other', roundTableRef: 'fleet-b' }])
    if (url === '/api/schedules/roundtable/morning-brief') return Promise.resolve({ name: 'morning-brief', namespace: 'roundtable', managedBy })
    if (url === '/api/schedules/roundtable/morning-brief/manifest?format=json') return Promise.resolve(JSON.parse(knightJson))
    return Promise.reject(new Error(`unexpected ${url}`))
  })
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/schedules" element={<div>schedules list</div>} />
        <Route path="/schedules/new" element={<ScheduleFormPage />} />
        <Route path="/schedules/:namespace/:name/edit" element={<ScheduleFormPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const yaml = () => screen.getByTestId('schedule-yaml').textContent ?? ''
const change = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

// The first poll wait is jittered +-10 % (#628); pin it so one interval is exactly one tick.
let random: ReturnType<typeof vi.spyOn>
afterEach(() => { random.mockRestore() })
beforeEach(() => {
  random = vi.spyOn(Math, 'random').mockReturnValue(0.5)
  mockGet.mockReset()
  mockPost.mockReset()
  mockPut.mockReset()
})

describe('ScheduleFormPage: new schedule', () => {
  it('builds the YAML live for a knight task, with the knights of the chosen table', async () => {
    serve()
    renderAt('/schedules/new')
    await waitFor(() => expect(screen.getByLabelText('Namespace')).toHaveValue('roundtable'))
    change('Name', 'morning-brief')
    change('Table', 'fleet-a')
    const knight = screen.getByLabelText('Knight')
    expect(within(knight).queryByText('percival')).toBeNull()
    expect(within(knight).getByText('galahad')).toBeInTheDocument()
    change('Knight', 'galahad')
    change('Task', 'Summarise the overnight alerts.')
    expect(yaml()).toContain('kind: Trigger')
    expect(yaml()).toContain('  name: morning-brief\n  namespace: roundtable\n')
    expect(yaml()).toContain('    knight:\n      name: galahad\n      task: Summarise the overnight alerts.\n      timeoutSeconds: 3600\n')
    expect(yaml()).toContain('  roundTableRef:\n    name: fleet-a\n')
  })

  it('switches the YAML to a chain and to a mission target', async () => {
    serve()
    renderAt('/schedules/new')
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    await waitFor(() => expect(screen.getByLabelText('Chain').tagName).toBe('SELECT'))
    change('Chain', 'daily-digest')
    change('Input (optional)', 'Digest for {{ .Event.Time }}')
    expect(yaml()).toContain('    chainRef:\n      name: daily-digest\n')
    expect(yaml()).toContain('  input: Digest for {{ .Event.Time }}\n')
    fireEvent.click(screen.getByRole('radio', { name: /Mission/ }))
    change('Objective', 'Review the week')
    change('Cost budget (USD)', '2.50')
    expect(yaml()).toContain('    mission:\n      costBudgetUSD: "2.50"\n      metaMission: true\n      objective: Review the week\n')
    expect(yaml()).not.toContain('input:')
    expect(within(screen.getByLabelText('Concurrency policy')).queryByText('Replace')).toBeNull()
  })

  it('previews the next three runs in the chosen time zone, and cron presets fill the cron', async () => {
    serve()
    renderAt('/schedules/new')
    fireEvent.click(screen.getByRole('button', { name: 'Mondays at 09:00' }))
    expect(screen.getByLabelText('Cron')).toHaveValue('0 9 * * 1')
    change('Time zone', 'Asia/Tokyo')
    const preview = screen.getByTestId('next-runs')
    expect(preview).toHaveTextContent('Next runs (Asia/Tokyo)')
    const items = within(preview).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    for (const li of items) expect(li).toHaveTextContent(/^Mon, .* 09:00$/)
    change('Cron', '61 * * * *')
    expect(screen.getByTestId('next-runs')).toHaveTextContent('minute: 61 is above the maximum 59')
  })

  it('POSTs the schedule and goes back to the list', async () => {
    serve()
    mockPost.mockResolvedValue({ name: 'nightly', namespace: 'roundtable', managedBy: 'api' })
    renderAt('/schedules/new')
    await waitFor(() => expect(screen.getByLabelText('Namespace')).toHaveValue('roundtable'))
    change('Name', 'nightly')
    change('Knight', 'galahad')
    change('Task', 'Check')
    fireEvent.click(screen.getByRole('button', { name: /Create schedule/ }))
    await screen.findByText('schedules list')
    expect(mockPost).toHaveBeenCalledWith('/api/schedules', {
      name: 'nightly', namespace: 'roundtable',
      spec: {
        source: { schedule: { cron: '0 7 * * 1-5', timeZone: 'UTC' } },
        target: { knight: { name: 'galahad', task: 'Check', timeoutSeconds: 3600 } },
        concurrency: { policy: 'Forbid' }, ttlSecondsAfterFinished: 86400,
      },
    })
  })

  it('shows the gateway field error next to the matching field', async () => {
    serve()
    mockPost.mockRejectedValue(new ApiError(400, 'invalid request: spec.source.schedule.cron: "every day" is not a valid cron expression', 'spec.source.schedule.cron'))
    renderAt('/schedules/new')
    change('Name', 'x')
    fireEvent.click(screen.getByRole('button', { name: /Create schedule/ }))
    const err = await screen.findByTestId('error-schedule-cron')
    expect(err).toHaveTextContent('"every day" is not a valid cron expression')
    expect(screen.queryByText('schedules list')).toBeNull()
    // Editing the field clears its error.
    change('Cron', '0 8 * * *')
    expect(screen.queryByTestId('error-schedule-cron')).toBeNull()
  })

  it('shows an error without a field, and a conflict, above the form', async () => {
    serve()
    mockPost.mockRejectedValue(new ApiError(409, 'conflict: trigger roundtable/x already exists'))
    renderAt('/schedules/new')
    change('Name', 'x')
    fireEvent.click(screen.getByRole('button', { name: /Create schedule/ }))
    expect(await screen.findByText(/already exists/)).toBeInTheDocument()
  })
})

describe('ScheduleFormPage: edit', () => {
  it('shows a failed schedule load as an error, not as an empty form', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/config') return Promise.resolve({ fleetPrefix: 'fleet', namespace: 'roundtable' })
      if (url.startsWith('/api/chains')) return Promise.resolve([])
      if (url === '/api/schedules/roundtable/morning-brief') return Promise.resolve({ name: 'morning-brief', namespace: 'roundtable', managedBy: 'api' })
      return Promise.reject(new ApiError(403, 'forbidden'))
    })
    renderAt('/schedules/roundtable/morning-brief/edit')
    expect(await screen.findByText(/Failed to load the schedule: forbidden/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Name')).toBeNull()
  })

  it('fills from an answer loaded after it opens, not from the one the store kept from the last visit', async () => {
    serve()
    const first = renderAt('/schedules/roundtable/morning-brief/edit')
    await waitFor(() => expect(screen.getByLabelText('Knight')).toHaveValue('galahad'))
    first.unmount()
    // The manifest changed (a save) while the store still holds the old answer.
    const saved = JSON.parse(knightJson)
    saved.spec.source.schedule.cron = '0 6 * * 1-5'
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/config') return Promise.resolve({ fleetPrefix: 'fleet', namespace: 'roundtable' })
      if (url.startsWith('/api/chains')) return Promise.resolve([])
      if (url === '/api/schedules/roundtable/morning-brief') return Promise.resolve({ name: 'morning-brief', namespace: 'roundtable', managedBy: 'api' })
      if (url.endsWith('/manifest?format=json')) return Promise.resolve(saved)
      return Promise.reject(new Error(`unexpected ${url}`))
    })
    renderAt('/schedules/roundtable/morning-brief/edit')
    await waitFor(() => expect(screen.getByLabelText('Cron')).toHaveValue('0 6 * * 1-5'))
  })

  it('starts from the manifest, previews it unchanged and PUTs the change', async () => {
    serve()
    mockPut.mockResolvedValue({})
    renderAt('/schedules/roundtable/morning-brief/edit')
    await waitFor(() => expect(screen.getByLabelText('Knight')).toHaveValue('galahad'))
    expect(screen.getByLabelText('Name')).toBeDisabled()
    expect(yaml()).toBe(knightYaml)
    change('Cron', '0 6 * * 1-5')
    expect(yaml()).toContain('      cron: 0 6 * * 1-5\n')
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }))
    await screen.findByText('schedules list')
    expect(mockPut).toHaveBeenCalledWith('/api/schedules/roundtable/morning-brief', expect.objectContaining({
      name: 'morning-brief', namespace: 'roundtable',
      spec: expect.objectContaining({ source: { schedule: { cron: '0 6 * * 1-5', timeZone: 'Europe/Berlin' } } }),
    }))
  })

  it('keeps hidden fields when the kind is switched to chain and back', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.endsWith('/manifest?format=json')) {
        const m = JSON.parse(knightJson)
        m.spec.input = undefined
        m.spec.concurrency = { ...m.spec.concurrency, maxActive: 3 }
        m.spec.dedupeKey = 'brief-{{date}}'
        return Promise.resolve(m)
      }
      if (url === '/api/schedules/roundtable/morning-brief') return Promise.resolve({ name: 'morning-brief', namespace: 'roundtable', managedBy: 'api' })
      if (url.startsWith('/api/chains')) return Promise.resolve([{ name: 'daily-digest' }])
      return Promise.reject(new Error(`unexpected ${url}`))
    })
    mockPut.mockResolvedValue({})
    renderAt('/schedules/roundtable/morning-brief/edit')
    await waitFor(() => expect(screen.getByLabelText('Knight')).toHaveValue('galahad'))
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    fireEvent.click(screen.getByRole('radio', { name: /Task to a knight/ }))
    await waitFor(() => expect(screen.getByLabelText('Knight')).toHaveValue('galahad'))
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }))
    await screen.findByText('schedules list')
    const spec = mockPut.mock.calls[0][1] as { spec: Record<string, any> }
    expect(spec.spec.dedupeKey).toBe('brief-{{date}}')
    expect(spec.spec.concurrency.maxActive).toBe(3)
  })

  it('offers no form for a Git-managed schedule', async () => {
    serve('git')
    renderAt('/schedules/roundtable/morning-brief/edit')
    expect(await screen.findByTestId('managed-in-git')).toHaveTextContent('managed in Git')
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull()
    expect(mockPut).not.toHaveBeenCalled()
  })
})

describe('NextRunsPreview', () => {
  it('lists three runs', () => {
    render(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={new Date('2026-11-25T18:00:00Z')} />)
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Thu, 26 Nov 2026, 07:00', 'Fri, 27 Nov 2026, 07:00', 'Sat, 28 Nov 2026, 07:00',
    ])
  })
})

describe('NextRunsPreview: gateway preview', () => {
  const NOW = new Date('2026-11-25T18:00:00Z')
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const flush = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }

  it('debounces, then shows local and UTC per row', async () => {
    mockGet.mockResolvedValue({ times: [{ time: '2026-11-26T06:00:00Z', local: 'Thu, 26 Nov 2026, 07:00' }] })
    const { rerender } = render(<NextRunsPreview cron="0 7 * * *" timeZone="Europe/Berlin" now={NOW} />)
    rerender(<NextRunsPreview cron="0 8 * * *" timeZone="Europe/Berlin" now={NOW} />)
    await flush(300)
    expect(mockGet).not.toHaveBeenCalled()
    await flush(200)
    expect(mockGet).toHaveBeenCalledTimes(1)
    expect(mockGet).toHaveBeenCalledWith('/api/schedules/preview?cron=0+8+*+*+*&timeZone=Europe%2FBerlin&count=5', expect.anything())
    expect(screen.getByRole('listitem')).toHaveTextContent('Thu, 26 Nov 2026, 07:00 · 2026-11-26T06:00:00Z UTC')
  })

  it('shows the gateway 422 message', async () => {
    mockGet.mockRejectedValue(new ApiError(422, 'minute: 61 is above the maximum 59'))
    render(<NextRunsPreview cron="61 * * * *" timeZone="UTC" now={NOW} />)
    await flush(500)
    expect(screen.getByRole('alert')).toHaveTextContent('minute: 61 is above the maximum 59')
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  it('falls back to the local parser on a 5xx', async () => {
    mockGet.mockRejectedValue(new ApiError(502, 'bad gateway'))
    render(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={NOW} />)
    await flush(500)
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('ignores a stale response', async () => {
    let resolveFirst: (v: unknown) => void = () => {}
    mockGet.mockImplementationOnce(() => new Promise((r) => { resolveFirst = r }))
    mockGet.mockResolvedValueOnce({ times: [{ time: '2026-11-26T08:00:00Z', local: 'second' }] })
    const { rerender } = render(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={NOW} />)
    await flush(400)
    rerender(<NextRunsPreview cron="0 8 * * *" timeZone="UTC" now={NOW} />)
    await flush(400)
    await act(async () => { resolveFirst({ times: [{ time: '2026-11-26T07:00:00Z', local: 'first' }] }) })
    expect(screen.getByRole('listitem')).toHaveTextContent('second')
    expect(screen.queryByText(/first/)).toBeNull()
  })

  it('drops the old gateway times while a zone change is pending', async () => {
    mockGet.mockResolvedValueOnce({ times: [{ time: '2026-11-26T06:00:00Z', local: 'Thu, 26 Nov 2026, 07:00' }] })
    mockGet.mockImplementationOnce(() => new Promise(() => {}))
    const { rerender } = render(<NextRunsPreview cron="0 7 * * *" timeZone="Europe/Berlin" now={NOW} />)
    await flush(500)
    expect(screen.getByRole('listitem')).toHaveTextContent('2026-11-26T06:00:00Z UTC')
    rerender(<NextRunsPreview cron="0 7 * * *" timeZone="Asia/Tokyo" now={NOW} />)
    expect(screen.getByTestId('next-runs')).toHaveTextContent('Next runs (Asia/Tokyo)')
    expect(screen.queryByText(/UTC/)).toBeNull()
    await flush(500)
    expect(mockGet).toHaveBeenLastCalledWith('/api/schedules/preview?cron=0+7+*+*+*&timeZone=Asia%2FTokyo&count=5', expect.anything())
    expect(screen.queryByText(/2026-11-26T06:00:00Z/)).toBeNull()
  })

  it('clears a gateway 422 message as soon as the cron changes', async () => {
    mockGet.mockRejectedValueOnce(new ApiError(422, 'minute: 61 is above the maximum 59'))
    mockGet.mockImplementationOnce(() => new Promise(() => {}))
    const { rerender } = render(<NextRunsPreview cron="61 * * * *" timeZone="UTC" now={NOW} />)
    await flush(500)
    expect(screen.getByRole('alert')).toHaveTextContent('minute: 61 is above the maximum 59')
    rerender(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={NOW} />)
    expect(screen.queryByRole('alert')).toBeNull()
    await flush(500)
    expect(mockGet).toHaveBeenCalledTimes(2)
  })

  it('makes no gateway call for an empty cron and says to enter one', async () => {
    const { rerender } = render(<NextRunsPreview cron="" timeZone="UTC" now={NOW} />)
    await flush(500)
    expect(mockGet).not.toHaveBeenCalled()
    expect(screen.getByTestId('next-runs')).toHaveTextContent('Enter a cron expression.')
    expect(screen.queryByRole('alert')).toBeNull()
    rerender(<NextRunsPreview cron="   " timeZone="UTC" now={NOW} />)
    await flush(500)
    expect(mockGet).not.toHaveBeenCalled()
    expect(screen.getByTestId('next-runs')).toHaveTextContent('Enter a cron expression.')
  })
})

describe('ScheduleFormPage: switching routes', () => {
  it('starts an empty new form when navigating from an edit page to /schedules/new', async () => {
    serve()
    render(
      <MemoryRouter initialEntries={['/schedules/roundtable/morning-brief/edit']}>
        <Link to="/schedules/new">new schedule</Link>
        <Routes>
          <Route path="/schedules" element={<div>schedules list</div>} />
          <Route path="/schedules/new" element={<ScheduleFormPage />} />
          <Route path="/schedules/:namespace/:name/edit" element={<ScheduleFormPage />} />
        </Routes>
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByLabelText('Knight')).toHaveValue('galahad'))
    expect(screen.getByLabelText('Name')).toBeDisabled()

    fireEvent.click(screen.getByRole('link', { name: 'new schedule' }))

    await waitFor(() => expect(screen.getByLabelText('Name')).toBeEnabled())
    expect(screen.getByLabelText('Name')).toHaveValue('')
    expect(screen.getByLabelText('Knight')).not.toHaveValue('galahad')
  })
})
