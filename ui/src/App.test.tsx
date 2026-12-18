import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from './App'
import type { NatsEvent } from './hooks/useWebSocket'
import type { OpenDeadLetters } from './hooks/useOpenDeadLetters'

let wsEvents: NatsEvent[] = []
vi.mock('./hooks/useWebSocket', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./hooks/useWebSocket')>()),
  useWebSocket: () => ({ events: wsEvents, connected: true, subscribeTopic: () => () => {} }),
  WebSocketProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
vi.mock('./hooks/useTables', () => ({ useTables: () => [] }))
const dead = vi.hoisted(() => ({ current: { count: 0, capped: false } as OpenDeadLetters }))
vi.mock('./hooks/useOpenDeadLetters', async (orig) => ({
  ...(await orig<typeof import('./hooks/useOpenDeadLetters')>()),
  useOpenDeadLetters: () => dead.current,
}))
let versionResult: { version: string; commit: string } | null = null
vi.mock('./hooks/useVersion', () => ({ useVersion: () => versionResult }))
vi.mock('./pages/Dashboard', () => ({ DashboardPage: () => <h2>Dashboard stub</h2> }))
const fleet = vi.hoisted(() => ({ throws: false }))
vi.mock('./pages/Fleet', () => ({
  FleetPage: () => {
    if (fleet.throws) throw new Error('Fleet exploded')
    return <h2>Fleet stub</h2>
  },
}))
vi.mock('./pages/Triggers', () => ({
  TriggersPage: () => <h2>Triggers list stub</h2>,
  TriggerDetailPage: () => <h2>Trigger detail stub</h2>,
}))
vi.mock('./pages/Schedules', () => ({ SchedulesPage: () => <h2>Schedules stub</h2> }))
vi.mock('./pages/Chat', () => ({ ChatPage: () => <h2>Chat stub</h2> }))
vi.mock('./pages/Dispatch', () => ({ DispatchPage: () => <h2>Dispatch stub</h2> }))
vi.mock('./pages/ScheduleDetail', () => ({ ScheduleDetailPage: () => <h2>Schedule detail stub</h2> }))

vi.mock('./pages/Briefings', () => ({ BriefingsPage: () => <h2>BriefingsPage stub</h2> }))
vi.mock('./pages/Live', () => ({ LivePage: () => <h2>LivePage stub</h2> }))
vi.mock('./pages/ScheduleForm', () => ({ ScheduleFormPage: () => <h2>ScheduleFormPage stub</h2> }))
vi.mock('./pages/MissionDetail', () => ({ MissionDetailPage: () => <h2>MissionDetailPage stub</h2> }))
vi.mock('./pages/Chains', () => ({ ChainsPage: () => <h2>ChainsPage stub</h2> }))
vi.mock('./pages/Sessions', () => ({ SessionsPage: () => <h2>SessionsPage stub</h2> }))
vi.mock('./pages/Missions', () => ({ MissionsPage: () => <h2>MissionsPage stub</h2> }))
vi.mock('./pages/Architecture', () => ({ ArchitecturePage: () => <h2>ArchitecturePage stub</h2> }))
vi.mock('./pages/Running', () => ({ RunningPage: () => <h2>RunningPage stub</h2> }))
vi.mock('./pages/History', () => ({ HistoryPage: () => <h2>HistoryPage stub</h2> }))
vi.mock('./pages/FailedTasks', () => ({ FailedTasksPage: () => <h2>FailedTasksPage stub</h2> }))

function renderAt(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)
}

// Route tests wait for document.title: after a redirect or a lazy page it is set one render
// later than the content the test waited for, and read at once it can still be the previous
// test's title (#776).
describe('App shell accessibility', { timeout: 15000 }, () => {
  afterEach(() => {
    vi.restoreAllMocks()
    wsEvents = []
  })

  it('labels the nav and menu button, and toggles aria-expanded', async () => {
    renderAt('/')
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy()
    const btn = screen.getByRole('button', { name: 'Open menu' })
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    expect(btn.getAttribute('aria-controls')).toBe('main-nav')
    fireEvent.click(btn)
    expect(screen.getByRole('button', { name: 'Close menu' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('hides the closed mobile nav from the tab order below md', () => {
    renderAt('/')
    const nav = document.getElementById('main-nav')!
    expect(nav).toHaveClass('invisible', 'md:visible')
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(nav).not.toHaveClass('invisible')
  })

  it('closes the open menu on Escape', () => {
    renderAt('/')
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Open menu' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('marks the current page, including nested paths', async () => {
    renderAt('/schedules/ns/name')
    await screen.findByText('Schedule detail stub', {}, { timeout: 4000 })
    expect(screen.getByRole('link', { name: /Schedules/ }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: /Fleet/ }).getAttribute('aria-current')).toBeNull()
    expect(screen.getByRole('link', { name: /Command Center/ }).getAttribute('aria-current')).toBeNull()
  })

  it('shows "?" in the nav badge when the dead-letter count failed', () => {
    dead.current = { count: 0, capped: false, error: true }
    renderAt('/')
    expect(screen.getByTitle('dead-letter count unavailable')).toHaveTextContent('?')
  })

  it('shows the count in the nav badge when there are open dead letters', () => {
    dead.current = { count: 3, capped: false }
    renderAt('/')
    expect(screen.getByTitle('3 open')).toHaveTextContent('3')
  })

  it('hides the nav badge at zero without an error', () => {
    dead.current = { count: 0, capped: false }
    renderAt('/')
    expect(screen.queryByTitle('0 open')).not.toBeInTheDocument()
    expect(screen.queryByTitle('dead-letter count unavailable')).not.toBeInTheDocument()
  })

  it('groups the sidebar under four headings holding ten destinations', () => {
    renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const headings = within(nav).getAllByRole('heading', { level: 2 }).map(h => h.textContent)
    expect(headings).toEqual(['Overview', 'Knights', 'Activity', 'Automation'])
    const groups = within(nav).getAllByRole('group')
    expect(groups.map(g => within(g).getAllByRole('link').map(l => l.textContent))).toEqual([
      ['Command Center', 'Chronicles'], ['Fleet', 'Talk'], ['Live', 'History', 'Failed & lost'], ['Chains', 'Schedules', 'Missions'],
    ])
    expect(within(nav).queryByRole('link', { name: 'Sessions' })).toBeNull()
    expect(within(nav).getByRole('link', { name: 'Architecture' }).getAttribute('href')).toBe('/architecture')
    expect(within(nav).queryByRole('link', { name: /Queues/ })).toBeNull()
  })

  it('redirects /queues to the Fleet Queues tab and keeps the query string', async () => {
    renderAt('/queues?table=x')
    expect(await screen.findByRole('heading', { name: 'Fleet stub' })).toBeTruthy()
    await waitFor(() => expect(document.title).toContain('Fleet: Queues'))
  })

  it('highlights Schedules on trigger detail pages and has no Triggers entry', async () => {
    renderAt('/triggers/ns/name')
    await screen.findByText('Trigger detail stub', {}, { timeout: 4000 })
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: /Schedules/ }).getAttribute('aria-current')).toBe('page')
    expect(within(nav).queryByRole('link', { name: /Triggers/ })).toBeNull()
  })

  it('redirects /triggers to the triggers tab of Schedules, keeping ?table=', async () => {
    renderAt('/triggers?table=x')
    await screen.findByText('Schedules stub', {}, { timeout: 4000 })
    await waitFor(() => expect(document.title).toBe('Schedules: All triggers - Round Table'))
  })

  it('moves /running and /flow to the Live page, titled by tab', async () => {
    renderAt('/flow?table=a')
    await screen.findByText('LivePage stub')
    await waitFor(() => expect(document.title).toBe('Live: Message Flow - Round Table'))
  })

  it('titles /running as the Live page', async () => {
    renderAt('/running?task=t1')
    await screen.findByText('LivePage stub')
    await waitFor(() => expect(document.title).toBe('Live - Round Table'))
  })

  it('has a skip link that focuses main', () => {
    renderAt('/')
    const skip = screen.getByRole('link', { name: 'Skip to content' })
    expect(document.querySelector('a')).toBe(skip)
    fireEvent.click(skip)
    expect(document.activeElement).toBe(document.getElementById('main'))
  })

  it('keeps Runs and Overnight off the sidebar and titles their History tabs', () => {
    renderAt('/history?tab=overnight')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).queryByRole('link', { name: /Overnight/ })).toBeNull()
    expect(within(nav).queryByRole('link', { name: /^Runs/ })).toBeNull()
    expect(document.title).toBe('History: Overnight - Round Table')
  })

  it('redirects /runs and /overnight to their History tab, keeping the query', async () => {
    renderAt('/runs?source=trigger&active=true')
    await waitFor(() => expect(document.title).toBe('History: Runs - Round Table'))
    expect(await screen.findByText('HistoryPage stub')).toBeTruthy()
    cleanup()
    renderAt('/overnight?since=24h&table=ops')
    await waitFor(() => expect(document.title).toBe('History: Overnight - Round Table'))
    expect(await screen.findByText('HistoryPage stub')).toBeTruthy()
  })

  it('sets the document title from the route and focuses main on navigation', async () => {
    renderAt('/')
    expect(document.title).toBe('Command Center - Round Table')
    fireEvent.click(screen.getByRole('link', { name: /Fleet/ }))
    await screen.findByText('Fleet stub')
    await waitFor(() => expect(document.title).toBe('Fleet - Round Table'))
    expect(document.activeElement).toBe(document.getElementById('main'))
  })

  it('redirects /roundtables to the Round Tables tab of Missions, keeping the query', async () => {
    renderAt('/roundtables?table=x')
    await screen.findByText('MissionsPage stub')
    await waitFor(() => expect(document.title).toBe('Missions: Round Tables - Round Table'))
    expect(screen.queryByRole('link', { name: 'Round Tables' })).toBeNull()
  })

  it('prefixes the title with the count of results that finished while the tab was hidden', () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    const { rerender } = renderAt('/')
    wsEvents = [
      { type: 'result', subject: 'fleet-a.results.t1', data: { knight: 'galahad', success: true }, timestamp: 't1', live: true },
      { type: 'result', subject: 'fleet-a.results.t2', data: { knight: 'galahad', success: false, result: 'boom' }, timestamp: 't2', live: true },
    ]
    rerender(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>)
    expect(document.title).toBe('(2, 1 failed) Command Center - Round Table')
  })

  it('renders another page after a page threw, without a reload', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    fleet.throws = true
    try {
      renderAt('/fleet')
      expect(await screen.findByRole('alert')).toBeTruthy()
      expect(screen.getByText('Something went wrong')).toBeTruthy()
      fleet.throws = false
      fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: /Command Center/ }))
      expect(await screen.findByText('Dashboard stub')).toBeTruthy()
      expect(screen.queryByText('Something went wrong')).toBeNull()
    } finally {
      fleet.throws = false
      consoleError.mockRestore()
    }
  })

  it('redirects /costs to Command Center with the cost panel open and the table kept', async () => {
    renderAt('/costs?table=x')
    expect(await screen.findByText('Dashboard stub')).toBeTruthy()
    await waitFor(() => expect(document.title).toBe('Cost details - Round Table'))
    expect(within(screen.getByRole('navigation', { name: 'Main' })).queryByRole('link', { name: /Cost Details/ })).toBeNull()
  })

  it('shows a not-found page for unknown paths', () => {
    renderAt('/does-not-exist')
    expect(screen.getByText('Page not found')).toBeTruthy()
    expect(document.title).toBe('Page not found - Round Table')
    expect(screen.getByRole('link', { name: 'Back to Command Center' }).getAttribute('href')).toBe('/')
  })

  it('renders the not-found title as h1 and keeps ?table= on the way back', () => {
    renderAt('/does-not-exist?table=dev')
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Back to Command Center' }).getAttribute('href')).toBe('/?table=dev')
  })

  it('moves /chat to the Chat tab of Talk, keeping the query string', async () => {
    renderAt('/chat?knight=a&ns=b&run=c&table=dev')
    expect(await screen.findByRole('tab', { name: 'Chat', selected: true })).toBeTruthy()
    await waitFor(() => expect(document.title).toBe('Talk: Chat - Round Table'))
  })

  it('moves /quests to the Dispatch tab of Talk', async () => {
    renderAt('/quests?table=dev')
    expect(await screen.findByRole('tab', { name: 'Dispatch', selected: true })).toBeTruthy()
    await waitFor(() => expect(document.title).toBe('Talk: Dispatch - Round Table'))
  })

  it('has one Talk entry in the sidebar and no Chat or Dispatch entry', () => {
    renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Talk' }).getAttribute('href')).toBe('/talk')
    expect(within(nav).queryByRole('link', { name: 'Chat' })).toBeNull()
    expect(within(nav).queryByRole('link', { name: 'Dispatch' })).toBeNull()
  })

  it('does not focus main on first load, even when effects run twice (StrictMode)', () => {
    render(<React.StrictMode><MemoryRouter initialEntries={['/']}><App /></MemoryRouter></React.StrictMode>)
    expect(document.activeElement).not.toBe(document.getElementById('main'))
  })
})

describe('old routes', () => {
  const MOVED: [string, string, string][] = [
    ['/costs', 'Dashboard stub', 'Cost details'],
    ['/queues', 'Fleet stub', 'Fleet: Queues'],
    ['/chat', 'Chat stub', 'Talk: Chat'],
    ['/quests', 'Dispatch stub', 'Talk: Dispatch'],
    ['/running', 'LivePage stub', 'Live'],
    ['/flow', 'LivePage stub', 'Live: Message Flow'],
    ['/runs', 'HistoryPage stub', 'History: Runs'],
    ['/overnight', 'HistoryPage stub', 'History: Overnight'],
    ['/triggers', 'Schedules stub', 'Schedules: All triggers'],
    ['/roundtables', 'MissionsPage stub', 'Missions: Round Tables'],
  ]
  it.each(MOVED)('%s?table=x lands on %s (%s)', async (path, stub, title) => {
    renderAt(`${path}?table=x`)
    expect(await screen.findByText(stub, {}, { timeout: 4000 })).toBeTruthy()
    await waitFor(() => expect(document.title).toContain(title))
  })
})

describe('routes', () => {
  const ROUTES: [string, string][] = [
    ['/', 'Dashboard stub'], ['/fleet', 'Fleet stub'], ['/live', 'LivePage stub'],
    ['/history', 'HistoryPage stub'], ['/missions', 'MissionsPage stub'],
    ['/roundtables', 'MissionsPage stub'], ['/talk', 'Chat stub'], ['/chat', 'Chat stub'], ['/quests', 'Dispatch stub'],
    ['/queues', 'Fleet stub'], ['/failed', 'FailedTasksPage stub'], ['/flow', 'LivePage stub'],
    ['/chronicles', 'BriefingsPage stub'], ['/chains', 'ChainsPage stub'], ['/triggers', 'Schedules stub'],
    ['/triggers/ns/t', 'Trigger detail stub'], ['/missions/m1', 'MissionDetailPage stub'],
    ['/schedules/ns/s', 'Schedule detail stub'], ['/schedules', 'Schedules stub'], ['/schedules/new', 'ScheduleFormPage stub'],
    ['/schedules/ns/s/edit', 'ScheduleFormPage stub'], ['/costs', 'Dashboard stub'],
    ['/sessions', 'SessionsPage stub'], ['/architecture', 'ArchitecturePage stub'],
  ]
  const TALK = ['Chat stub', 'Dispatch stub']
  it.each(ROUTES)('%s shows %s and no other page', async (path, stub) => {
    renderAt(path)
    expect(await screen.findByText(stub, {}, { timeout: 4000 })).toBeTruthy()
    const shown = screen.getAllByText(/ stub$/).map((e) => e.textContent)
    // Talk mounts both its tab panels, so Chat and Dispatch together are one page.
    expect(shown).toEqual(TALK.includes(stub) ? TALK : [stub])
  })
})

describe('Kubernetes health banner', () => {
  const BANNER = 'Kubernetes unavailable: the dashboard API cannot read cluster state'
  afterEach(() => { vi.unstubAllGlobals() })

  it('warns when /api/health reports kubernetes unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'ok', kubernetes: 'unavailable', nats: 'connected' }), { headers: { 'Content-Type': 'application/json' } })))
    renderAt('/')
    expect((await screen.findByRole('alert')).textContent).toBe(BANNER)
  })

  it('shows no banner when connected', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ status: 'ok', kubernetes: 'connected', nats: 'connected' }), { headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', f)
    renderAt('/')
    await waitFor(() => expect(f).toHaveBeenCalled())
    expect(screen.queryByText(BANNER)).toBeNull()
  })

  it('hides the banner after a failed later poll', async () => {
    vi.useFakeTimers()
    try {
      let healthCalls = 0
      const f = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/api/health') && healthCalls++ === 0) {
          return new Response(JSON.stringify({ status: 'ok', kubernetes: 'unavailable', nats: 'connected' }), { headers: { 'Content-Type': 'application/json' } })
        }
        return new Response('boom', { status: 500 })
      })
      vi.stubGlobal('fetch', f)
      renderAt('/')
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(screen.getByRole('alert').textContent).toBe(BANNER)
      await act(async () => { await vi.advanceTimersByTimeAsync(60000) })
      expect(healthCalls).toBeGreaterThanOrEqual(2)
      expect(screen.queryByText(BANNER)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows no banner when the health request fails', async () => {
    const f = vi.fn(async () => new Response('boom', { status: 500 }))
    vi.stubGlobal('fetch', f)
    renderAt('/')
    await waitFor(() => expect(f).toHaveBeenCalled())
    expect(screen.queryByText(BANNER)).toBeNull()
  })
})

describe('build version footer', () => {
  beforeEach(() => { versionResult = null })

  it('shows the version and short commit', () => {
    versionResult = { version: '1.2.3', commit: 'abcdef0123456789' }
    renderAt('/')
    expect(screen.getByTestId('build-version').textContent).toBe('v1.2.3 (abcdef0)')
  })

  it('is absent while loading or when the fetch failed', () => {
    renderAt('/')
    expect(screen.queryByTestId('build-version')).toBeNull()
  })
})

describe('command palette shortcut', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const SOURCES = ['/api/fleet', '/api/schedules', '/api/missions', '/api/triggers']
  const fetched = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map((c) => String(c[0]))
  const paletteFetches = (f: ReturnType<typeof vi.fn>) => fetched(f).filter((u) => SOURCES.some((s) => u.startsWith(s)))

  it('does not fetch before first open, then opens on Ctrl+K', async () => {
    const f = vi.fn(() => Promise.resolve(new Response('[]')))
    vi.stubGlobal('fetch', f)
    renderAt('/')
    expect(paletteFetches(f)).toEqual([])
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true })
    expect(await screen.findByRole('dialog', { name: 'Search' })).toBeTruthy()
    await waitFor(() => expect(paletteFetches(f).length).toBeGreaterThan(0))
  })

  it('ignores Ctrl+K while typing in an input', async () => {
    const f = vi.fn(() => Promise.resolve(new Response('[]')))
    vi.stubGlobal('fetch', f)
    renderAt('/')
    const input = document.createElement('input')
    document.body.appendChild(input)
    try {
      input.focus()
      fireEvent.keyDown(input, { key: 'k', ctrlKey: true })
      // Let any deferred palette open/fetch run before asserting it did not happen.
      await act(() => new Promise((r) => setTimeout(r, 20)))
      expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull()
      expect(paletteFetches(f)).toEqual([])
    } finally {
      input.remove()
    }
  })
})
