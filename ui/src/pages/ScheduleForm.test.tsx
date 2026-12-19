import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { ScheduleFormPage, NextRunsPreview } from './ScheduleForm'
import { nextRuns } from '../lib/cron'
import { apiGet, apiPost, apiPut, ApiError } from '../lib/api'
import * as store from '../lib/polledStore'
import { schedulePreviewUrl } from '../lib/schedules'
import type { CardEntry } from '../lib/cards'
import knightJson from '../lib/__fixtures__/schedule-manifests/knight.json?raw'
import knightYaml from '../lib/__fixtures__/schedule-manifests/knight.yaml?raw'

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>()
  return { ApiError: actual.ApiError, apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn() }
})
vi.mock('../lib/cron', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/cron')>()
  return { ...actual, nextRuns: vi.fn(actual.nextRuns) }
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

  it('shows the other schedule when navigating from one edit page to another', async () => {
    serve()
    const other = JSON.parse(knightJson)
    other.metadata.name = 'evening-brief'
    other.spec.source.schedule.cron = '0 18 * * *'
    const base = mockGet.getMockImplementation()!
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/schedules/roundtable/evening-brief') return Promise.resolve({ name: 'evening-brief', namespace: 'roundtable', managedBy: 'api' })
      if (url === '/api/schedules/roundtable/evening-brief/manifest?format=json') return Promise.resolve(other)
      return base(url)
    })
    render(
      <MemoryRouter initialEntries={['/schedules/roundtable/morning-brief/edit']}>
        <Link to="/schedules/roundtable/evening-brief/edit">evening</Link>
        <Routes>
          <Route path="/schedules/:namespace/:name/edit" element={<ScheduleFormPage />} />
        </Routes>
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('morning-brief'))
    fireEvent.click(screen.getByRole('link', { name: 'evening' }))
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('evening-brief'))
    expect(screen.getByLabelText('Cron')).toHaveValue('0 18 * * *')
  })
})

const zoneValues = () => Array.from(document.querySelectorAll('#schedule-timezones option')).map((o) => (o as HTMLOptionElement).value)

describe('ScheduleFormPage: time zone suggestions', () => {
  const original = (Intl as unknown as { supportedValuesOf?: unknown }).supportedValuesOf
  afterEach(() => { (Intl as unknown as { supportedValuesOf?: unknown }).supportedValuesOf = original })
  const stub = (v: unknown) => { (Intl as unknown as { supportedValuesOf?: unknown }).supportedValuesOf = v }

  it('asks the browser for time zones and puts UTC first when it is missing', () => {
    const fn = vi.fn(() => ['Europe/Berlin', 'Asia/Tokyo'])
    stub(fn)
    serve()
    renderAt('/schedules/new')
    expect(fn).toHaveBeenCalledWith('timeZone')
    expect(zoneValues()).toEqual(['UTC', 'Europe/Berlin', 'Asia/Tokyo'])
  })

  it('does not repeat UTC when the browser lists it', () => {
    stub(() => ['Africa/Abidjan', 'UTC'])
    serve()
    renderAt('/schedules/new')
    expect(zoneValues()).toEqual(['Africa/Abidjan', 'UTC'])
  })

  it('offers only UTC when the browser cannot list zones', () => {
    stub(undefined)
    serve()
    renderAt('/schedules/new')
    expect(zoneValues()).toEqual(['UTC'])
  })

  it('offers only UTC when listing zones throws', () => {
    stub(() => { throw new RangeError('nope') })
    serve()
    renderAt('/schedules/new')
    expect(zoneValues()).toEqual(['UTC'])
  })
})

describe('ScheduleFormPage: form behaviour', () => {
  it('marks the selected target kind and moves the mark on click', () => {
    serve()
    renderAt('/schedules/new')
    const state = () => ['Task to a knight', 'Chain', 'Mission'].map((n) => screen.getByRole('radio', { name: new RegExp(n) }).getAttribute('aria-checked'))
    expect(state()).toEqual(['true', 'false', 'false'])
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    expect(state()).toEqual(['false', 'true', 'false'])
    fireEvent.click(screen.getByRole('radio', { name: /Mission/ }))
    expect(state()).toEqual(['false', 'false', 'true'])
  })

  it('shows only the fields of the chosen kind', () => {
    serve()
    renderAt('/schedules/new')
    expect(screen.getByLabelText('Task')).toBeInTheDocument()
    expect(screen.queryByLabelText('Objective')).toBeNull()
    expect(screen.queryByLabelText('Chain')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    expect(screen.getByLabelText('Chain')).toBeInTheDocument()
    expect(screen.queryByLabelText('Task')).toBeNull()
    expect(screen.queryByLabelText('Objective')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: /Mission/ }))
    expect(screen.getByLabelText('Objective')).toBeInTheDocument()
    expect(screen.queryByLabelText('Chain')).toBeNull()
    expect(screen.queryByLabelText('Task')).toBeNull()
  })

  it('words the table hint by kind', () => {
    serve()
    renderAt('/schedules/new')
    expect(screen.getByText(/Optional: by default the target Chain's or knight's table\./)).toBeInTheDocument()
    expect(screen.queryByText('A mission target needs a table.')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: /Mission/ }))
    expect(screen.getByText('A mission target needs a table.')).toBeInTheDocument()
    expect(screen.queryByText(/Optional: by default/)).toBeNull()
  })

  it('lists the tables, plus a typed one, sorted and once', () => {
    serve()
    renderAt('/schedules/new')
    const options = () => Array.from((screen.getByLabelText('Table') as HTMLSelectElement).options).map((o) => o.value)
    expect(options()).toEqual(['', 'fleet-a', 'fleet-b'])
    change('Table', 'fleet-b')
    expect(options()).toEqual(['', 'fleet-a', 'fleet-b'])
  })

  it('writes every field into the YAML', () => {
    serve()
    renderAt('/schedules/new')
    change('Namespace', 'team-x')
    change('Name', 'n1')
    change('Knight', 'galahad')
    change('Task', 'T')
    change('Time zone', 'Asia/Tokyo')
    fireEvent.click(screen.getByLabelText(/Suspended/))
    expect(yaml()).toContain('  name: n1\n  namespace: team-x\n')
    expect(yaml()).toContain('suspend: true')
    expect(yaml()).toContain('timeZone: Asia/Tokyo')
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    change('Concurrency policy', 'Replace')
    expect(yaml()).toContain('policy: Replace')
    expect(screen.getByLabelText(/Suspended/)).toBeChecked()
  })

  it('types a chain and a knight name when none are known to pick from', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.startsWith('/api/chains')) return Promise.resolve([])
      return Promise.resolve({ namespace: 'roundtable' })
    })
    renderAt('/schedules/new')
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    await act(async () => {})
    expect(screen.getByLabelText('Chain').tagName).toBe('INPUT')
    change('Chain', 'typed-chain')
    expect(yaml()).toContain('name: typed-chain')
  })

  it('keeps a typed chain and knight in the lists, and sorts them', async () => {
    serve()
    renderAt('/schedules/new')
    const names = (label: string) => Array.from((screen.getByLabelText(label) as HTMLSelectElement).options).map((o) => o.value).slice(1)
    expect(names('Knight')).toEqual(['galahad', 'percival'])
    change('Knight', 'percival')
    change('Table', 'fleet-a')
    expect(names('Knight')).toEqual(['galahad', 'percival'])
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    await waitFor(() => expect(screen.getByLabelText('Chain').tagName).toBe('SELECT'))
    // table fleet-a: its own chain, no fleet-b chain
    expect(names('Chain')).toEqual(['daily-digest'])
    change('Table', '')
    expect(names('Chain')).toEqual(['daily-digest', 'other'])
    change('Chain', 'other')
    change('Table', 'fleet-a')
    expect(names('Chain')).toEqual(['daily-digest', 'other'])
  })

  it('lists chains without a table on every table', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.startsWith('/api/chains')) return Promise.resolve([{ name: 'free' }, { name: 'b-only', roundTableRef: 'fleet-b' }])
      return Promise.resolve({ namespace: 'roundtable' })
    })
    renderAt('/schedules/new')
    change('Table', 'fleet-a')
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    await waitFor(() => expect(screen.getByLabelText('Chain').tagName).toBe('SELECT'))
    expect(Array.from((screen.getByLabelText('Chain') as HTMLSelectElement).options).map((o) => o.value).slice(1)).toEqual(['free'])
  })

  it('offers Replace only for a chain and falls back to Forbid for other kinds', () => {
    serve()
    renderAt('/schedules/new')
    const policies = () => Array.from((screen.getByLabelText('Concurrency policy') as HTMLSelectElement).options).map((o) => o.value)
    expect(policies()).toEqual(['Allow', 'Forbid'])
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    expect(policies()).toEqual(['Allow', 'Forbid', 'Replace'])
    change('Concurrency policy', 'Replace')
    fireEvent.click(screen.getByRole('radio', { name: /Mission/ }))
    expect(screen.getByLabelText('Concurrency policy')).toHaveValue('Forbid')
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    change('Concurrency policy', 'Allow')
    fireEvent.click(screen.getByRole('radio', { name: /Task to a knight/ }))
    expect(screen.getByLabelText('Concurrency policy')).toHaveValue('Allow')
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    change('Concurrency policy', 'Replace')
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    expect(screen.getByLabelText('Concurrency policy')).toHaveValue('Replace')
  })

  it('does not submit the form natively and shows Saving… while it saves', async () => {
    serve()
    let finish: (v: unknown) => void = () => {}
    mockPost.mockImplementation(() => new Promise((r) => { finish = r }))
    renderAt('/schedules/new')
    change('Name', 'x')
    const form = screen.getByRole('button', { name: /Create schedule/ }).closest('form') as HTMLFormElement
    const ev = new Event('submit', { bubbles: true, cancelable: true })
    await act(async () => { form.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    expect(screen.getByRole('button', { name: /Saving…/ })).toBeDisabled()
    await act(async () => { finish({}) })
    await screen.findByText('schedules list')
  })

  it('enables the button again and clears the old error when a failed save is retried', async () => {
    serve()
    mockPost.mockRejectedValueOnce(new Error('boom'))
    mockPost.mockReturnValueOnce(new Promise(() => {}))
    renderAt('/schedules/new')
    change('Name', 'x')
    fireEvent.click(screen.getByRole('button', { name: /Create schedule/ }))
    expect(await screen.findByText('boom')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Create schedule/ })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: /Create schedule/ }))
    await waitFor(() => expect(screen.queryByText('boom')).toBeNull())
    expect(screen.getByRole('button', { name: /Saving…/ })).toBeDisabled()
  })

  it('shows a generic message for an error that is not an Error', async () => {
    serve()
    mockPost.mockRejectedValue('weird')
    renderAt('/schedules/new')
    change('Name', 'x')
    fireEvent.click(screen.getByRole('button', { name: /Create schedule/ }))
    expect(await screen.findByText('Saving failed')).toBeInTheDocument()
  })

  it('shows a field error of an ApiError without a mapped field above the form, and an unfielded ApiError too', async () => {
    serve()
    mockPost.mockRejectedValue(new ApiError(500, 'server exploded'))
    renderAt('/schedules/new')
    change('Name', 'x')
    fireEvent.click(screen.getByRole('button', { name: /Create schedule/ }))
    expect(await screen.findByText('server exploded')).toBeInTheDocument()
  })

  it('clears the banner error when a field is edited', async () => {
    serve()
    mockPost.mockRejectedValue(new ApiError(409, 'conflict: exists'))
    renderAt('/schedules/new')
    change('Name', 'x')
    fireEvent.click(screen.getByRole('button', { name: /Create schedule/ }))
    await screen.findByText('conflict: exists')
    change('Namespace', 'other')
    expect(screen.queryByText('conflict: exists')).toBeNull()
  })

  it('clears a kind error and the banner when the kind changes, and shows the kind error', async () => {
    serve()
    mockPost.mockRejectedValue(new ApiError(400, 'invalid request: spec.target: exactly one target', 'spec.target'))
    renderAt('/schedules/new')
    change('Name', 'x')
    fireEvent.click(screen.getByRole('button', { name: /Create schedule/ }))
    const err = await screen.findByTestId('error-schedule-kind')
    expect(err).toHaveTextContent(/target/)
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    expect(screen.queryByTestId('error-schedule-kind')).toBeNull()
  })

  it('names the schedule in the edit title and says New schedule otherwise', async () => {
    serve()
    renderAt('/schedules/new')
    expect(screen.getByRole('heading', { name: 'New schedule' })).toBeInTheDocument()
    renderAt('/schedules/roundtable/morning-brief/edit')
    expect(await screen.findByRole('heading', { name: 'Edit morning-brief' })).toBeInTheDocument()
  })

  it('shows a spinner while an edit loads, not the form', () => {
    mockGet.mockImplementation(() => new Promise(() => {}))
    renderAt('/schedules/roundtable/morning-brief/edit')
    expect(screen.queryByLabelText('Name')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows a clipboard failure above the form when copying the YAML fails', async () => {
    serve()
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderAt('/schedules/new')
    await waitFor(() => expect(screen.getByLabelText('Namespace')).toHaveValue('roundtable'))
    fireEvent.click(screen.getByRole('button', { name: 'Copy YAML' }))
    expect(await screen.findByText(/Copying to the clipboard failed/)).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith(yaml())
  })

  it('keeps a namespace typed before the config answers', async () => {
    serve()
    renderAt('/schedules/new')
    change('Namespace', 'mine')
    await act(async () => {})
    expect(screen.getByLabelText('Namespace')).toHaveValue('mine')
  })

  it('refreshes the preview clock every minute', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    try {
      vi.setSystemTime(new Date('2026-11-25T06:59:30Z'))
      mockGet.mockRejectedValue(new ApiError(502, 'bad'))
      renderAt('/schedules/new')
      change('Cron', '0 7 * * *')
      change('Time zone', 'UTC')
      const first = () => within(screen.getByTestId('next-runs')).getAllByRole('listitem')[0].textContent
      expect(first()).toBe('Wed, 25 Nov 2026, 07:00')
      await act(async () => { await vi.advanceTimersByTimeAsync(61_000) })
      expect(first()).toBe('Thu, 26 Nov 2026, 07:00')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('NextRunsPreview: more cases', () => {
  const NOW = new Date('2026-11-25T18:00:00Z')
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const flush = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
  const alerts = () => screen.queryByRole('alert')

  it('says UTC when the zone is empty', () => {
    render(<NextRunsPreview cron="0 7 * * *" timeZone="" now={NOW} />)
    expect(screen.getByTestId('next-runs')).toHaveTextContent('Next runs (UTC)')
  })

  it.each([400, 499])('shows the message of a %i from the gateway', async (status) => {
    mockGet.mockRejectedValue(new ApiError(status, `rejected ${status}`))
    render(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={NOW} />)
    await flush(500)
    expect(alerts()).toHaveTextContent(`rejected ${status}`)
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  it.each([399, 500])('falls back to the local parser on a %i', async (status) => {
    mockGet.mockRejectedValue(new ApiError(status, 'meh'))
    render(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={NOW} />)
    await flush(500)
    expect(alerts()).toBeNull()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
  })

  it('falls back to the local parser on a network error without a status', async () => {
    mockGet.mockRejectedValue(new Error('network down'))
    render(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={NOW} />)
    await flush(500)
    expect(alerts()).toBeNull()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
  })

  it('shows the local runs while the gateway has not answered, and not once it has', async () => {
    mockGet.mockResolvedValue({ times: [{ time: '2026-11-26T07:00:00Z', local: 'remote row' }] })
    render(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={NOW} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    await flush(500)
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByRole('listitem')).toHaveTextContent('remote row')
  })

  it('shows a gateway answer with no runs, or with no times at all, as no run', async () => {
    mockGet.mockResolvedValueOnce({ times: [] })
    const { unmount } = render(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={NOW} />)
    await flush(500)
    expect(screen.getByTestId('next-runs')).toHaveTextContent('No run in the next five years.')
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
    unmount()
    mockGet.mockResolvedValueOnce({})
    render(<NextRunsPreview cron="0 8 * * *" timeZone="UTC" now={NOW} />)
    await flush(500)
    expect(screen.getByTestId('next-runs')).toHaveTextContent('No run in the next five years.')
  })

  it('says no run when the local parser finds none', () => {
    render(<NextRunsPreview cron="0 0 31 2 *" timeZone="UTC" now={NOW} />)
    expect(screen.getByTestId('next-runs')).toHaveTextContent('No run in the next five years.')
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  it('shows a cron error from the local parser', () => {
    render(<NextRunsPreview cron="61 * * * *" timeZone="UTC" now={NOW} />)
    expect(screen.getByTestId('next-runs')).toHaveTextContent('minute: 61 is above the maximum 59')
  })

  it('shows a generic message when the local parser fails unexpectedly', () => {
    vi.mocked(nextRuns).mockImplementationOnce(() => { throw new Error('internal') })
    render(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={NOW} />)
    expect(screen.getByTestId('next-runs')).toHaveTextContent('Cannot compute the next runs')
    expect(screen.queryByText(/internal/)).toBeNull()
  })

  it('restarts the debounce when the input changes back and forth', async () => {
    mockGet.mockResolvedValue({ times: [] })
    const { rerender } = render(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={NOW} />)
    await flush(300)
    rerender(<NextRunsPreview cron="0 8 * * *" timeZone="UTC" now={NOW} />)
    await flush(50)
    rerender(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={NOW} />)
    await flush(100)
    expect(mockGet).not.toHaveBeenCalled()
    await flush(400)
    expect(mockGet).toHaveBeenCalledTimes(1)
  })
})

// Mutation-run gaps: each test pins a behaviour a user sees, so a wrong change to the form fails it.
describe('ScheduleFormPage: mutation gaps', () => {
  // Serve the standard fixtures, with the edit's manifest changed by `edit`.
  function serveManifest(edit: (m: any) => void) {
    const m = JSON.parse(knightJson)
    edit(m)
    serve()
    const base = mockGet.getMockImplementation()!
    mockGet.mockImplementation((url: string) => (url.endsWith('/manifest?format=json') ? Promise.resolve(m) : base(url)))
  }
  const options = (label: string) => Array.from((screen.getByLabelText(label) as HTMLSelectElement).options).map((o) => o.value)

  it('keeps the spinner until the manifest has loaded, not only the schedule', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/config') return Promise.resolve({ fleetPrefix: 'fleet', namespace: 'roundtable' })
      if (url.startsWith('/api/chains')) return Promise.resolve([])
      if (url === '/api/schedules/roundtable/morning-brief') return Promise.resolve({ name: 'morning-brief', namespace: 'roundtable', managedBy: 'api' })
      return new Promise(() => {})
    })
    renderAt('/schedules/roundtable/morning-brief/edit')
    await act(async () => {})
    expect(screen.queryByLabelText('Name')).toBeNull()
  })

  it('types a chain when the chains answer is not a list', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.startsWith('/api/chains')) return Promise.resolve({ message: 'not a list' })
      return Promise.resolve({ namespace: 'roundtable' })
    })
    renderAt('/schedules/new')
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    await act(async () => {})
    expect(screen.getByLabelText('Chain').tagName).toBe('INPUT')
  })

  it('remounts the form for the same name in another namespace', async () => {
    serve()
    const other = JSON.parse(knightJson)
    other.metadata.namespace = 'team-x'
    const base = mockGet.getMockImplementation()!
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/schedules/team-x/morning-brief') return Promise.resolve({ name: 'morning-brief', namespace: 'team-x', managedBy: 'api' })
      if (url === '/api/schedules/team-x/morning-brief/manifest?format=json') return Promise.resolve(other)
      return base(url)
    })
    render(
      <MemoryRouter initialEntries={['/schedules/roundtable/morning-brief/edit']}>
        <Link to="/schedules/team-x/morning-brief/edit">other namespace</Link>
        <Routes>
          <Route path="/schedules/:namespace/:name/edit" element={<ScheduleFormPage />} />
        </Routes>
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByLabelText('Namespace')).toHaveValue('roundtable'))
    fireEvent.click(screen.getByRole('link', { name: 'other namespace' }))
    await waitFor(() => expect(screen.getByLabelText('Namespace')).toHaveValue('team-x'))
  })

  it('keeps a field error when the target kind changes', async () => {
    serve()
    mockPost.mockRejectedValue(new ApiError(400, 'invalid request: spec.source.schedule.cron: "every day" is not a valid cron expression', 'spec.source.schedule.cron'))
    renderAt('/schedules/new')
    change('Name', 'x')
    fireEvent.click(screen.getByRole('button', { name: /Create schedule/ }))
    await screen.findByTestId('error-schedule-cron')
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    expect(screen.getByTestId('error-schedule-cron')).toHaveTextContent('"every day" is not a valid cron expression')
  })

  it('shows a plain Error that carries a field as a banner, not as that field', async () => {
    serve()
    mockPost.mockRejectedValue(Object.assign(new Error('boom'), { field: 'spec.source.schedule.cron' }))
    renderAt('/schedules/new')
    change('Name', 'x')
    fireEvent.click(screen.getByRole('button', { name: /Create schedule/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('boom')
    expect(screen.queryByTestId('error-schedule-cron')).toBeNull()
  })

  it('shows a save error as the only alert, and no alert before a save fails', async () => {
    serve()
    renderAt('/schedules/new')
    await act(async () => {})
    expect(screen.queryByRole('alert')).toBeNull()
    mockPost.mockRejectedValue(new ApiError(409, 'conflict: banner'))
    change('Name', 'x')
    fireEvent.click(screen.getByRole('button', { name: /Create schedule/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('conflict: banner')
  })

  it('lists a table the manifest names, sorted with the known ones', async () => {
    serveManifest((m) => { m.spec.roundTableRef = { name: 'aaa-legacy' } })
    renderAt('/schedules/roundtable/morning-brief/edit')
    await waitFor(() => expect(screen.getByLabelText('Knight')).toHaveValue('galahad'))
    expect(options('Table')).toEqual(['', 'aaa-legacy', 'fleet-a', 'fleet-b'])
  })

  it('types a knight, and a knight name in the list is sorted', async () => {
    // No known knight on this table: the knight is typed.
    serveManifest((m) => { m.spec.roundTableRef = { name: 'aaa-legacy' }; m.spec.target.knight.name = '' })
    renderAt('/schedules/roundtable/morning-brief/edit')
    await waitFor(() => expect(screen.getByLabelText('Knight').tagName).toBe('INPUT'))
    change('Knight', 'typed-knight')
    expect(yaml()).toContain('      name: typed-knight\n')
  })

  it('sorts the knights of the table, including one the manifest names', async () => {
    serveManifest((m) => { m.spec.target.knight.name = 'aaron' })
    renderAt('/schedules/roundtable/morning-brief/edit')
    await waitFor(() => expect(screen.getByLabelText('Knight')).toHaveValue('aaron'))
    expect(options('Knight').slice(1)).toEqual(['aaron', 'galahad'])
  })

  it('sorts the chains', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.startsWith('/api/chains')) return Promise.resolve([{ name: 'zeta' }, { name: 'alpha' }])
      return Promise.resolve({ namespace: 'roundtable' })
    })
    renderAt('/schedules/new')
    fireEvent.click(screen.getByRole('radio', { name: /Chain/ }))
    await waitFor(() => expect(screen.getByLabelText('Chain').tagName).toBe('SELECT'))
    expect(options('Chain').slice(1)).toEqual(['alpha', 'zeta'])
  })

  it('highlights only the cron preset that matches the cron', () => {
    serve()
    renderAt('/schedules/new')
    const presets = within(screen.getByLabelText('Cron presets')).getAllByRole('button')
    fireEvent.click(screen.getByRole('button', { name: 'Mondays at 09:00' }))
    const lit = presets.filter((b) => b.className.includes('text-roundtable-gold'))
    expect(lit).toHaveLength(1)
    expect(lit[0]).toHaveTextContent('Mondays at 09:00')
  })

  it('keeps the other gateway runs when the preview is refreshed and fails', async () => {
    vi.useFakeTimers()
    try {
      const url = schedulePreviewUrl('0 7 * * *', 'UTC', 5)
      mockGet.mockResolvedValueOnce({ times: [{ time: '2026-11-26T07:00:00Z', local: 'remote row' }] })
      render(<NextRunsPreview cron="0 7 * * *" timeZone="UTC" now={new Date('2026-11-25T18:00:00Z')} />)
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })
      expect(screen.getByRole('listitem')).toHaveTextContent('remote row')
      mockGet.mockRejectedValueOnce(new ApiError(502, 'bad gateway'))
      await act(async () => { await store.refresh(url, { withTotal: false, text: false }) })
      expect(screen.queryByText('remote row')).toBeNull()
      expect(screen.getAllByRole('listitem')).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })
})
