import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { SessionsPage, PodGoneNotice } from './Sessions'

const fleet = vi.hoisted(() => ({
  state: { knights: [] as { name: string; domain: string; status: string }[], loading: false, error: null as string | null },
  refresh: vi.fn(),
}))
vi.mock('../hooks/useFleet', () => ({
  useFleet: () => ({ ...fleet.state, refresh: fleet.refresh }),
}))

const KNIGHTS = [
  { name: 'galahad', domain: 'security', status: 'online' },
  { name: 'lancelot', domain: 'dev', status: 'online' },
  { name: 'bedivere', domain: 'ops', status: 'online' },
]
const ENTRY = { id: 'g1', parentId: null, type: 'message', role: 'user', text: 'galahad prompt', timestamp: '2026-11-24T10:00:00Z' }
const TOOL = { id: 'g2', parentId: null, type: 'tool_use', toolName: 'bash', input: 'ls', timestamp: '2026-11-24T10:01:00Z' }
const HISTORY = {
  sessions: [
    { id: 's-new', pod: 'galahad-a', runId: 'run-1', startedAt: '2026-11-24T10:00:00Z', entryCount: 1, messageCount: 1, firstPrompt: 'new', sizeBytes: null },
    { id: 's-gone', pod: 'galahad-c', runId: 'run-2', startedAt: '2026-11-24T08:00:00Z', entryCount: 1, messageCount: 1, firstPrompt: 'gone', sizeBytes: null },
  ],
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

let recentGate: Promise<void> | null
let statsStatus: number

beforeEach(() => {
  fleet.state = { knights: KNIGHTS, loading: false, error: null }
  fleet.refresh.mockClear()
  recentGate = null
  statsStatus = 200
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const u = new URL(String(input), 'http://x')
    const knight = u.pathname.match(/\/api\/fleet\/([^/]+)\/session$/)?.[1] ?? ''
    const pod = u.searchParams.get('pod')
    switch (u.searchParams.get('type')) {
      case 'stats':
        return statsStatus === 200 ? json({ knight, session: null, runtime: { uptime: 1, activeTasks: 0, model: 'm' } }) : new Response('down', { status: statsStatus })
      case 'recent':
        if (recentGate) await recentGate
        return json({ entries: knight === 'galahad' ? [ENTRY, TOOL] : [] })
      case 'tree': return json({ nodes: [] })
      case 'history': return json(knight === 'galahad' ? HISTORY : { sessions: [] })
      case 'session':
        if (pod === 'galahad-c') return json({ error: 'pod gone', podGone: true, pod }, 410)
        return json({ entries: [{ ...ENTRY, id: 'a1', text: 'archived prompt' }], total: 1, hasMore: false, startedAt: '2026-11-24T09:00:00Z' })
      default: return json({})
    }
  }))
})
afterEach(() => vi.unstubAllGlobals())

const renderPage = (url = '/sessions') => render(<MemoryRouter initialEntries={[url]}><SessionsPage /></MemoryRouter>)
const knightOptions = () => Array.from((screen.getByLabelText('Knight') as HTMLSelectElement).options).map(o => o.textContent ?? '')

describe('PodGoneNotice', () => {
  it('shows the pod and no back button without onBack', () => {
    render(<MemoryRouter><PodGoneNotice pod="galahad-c" /></MemoryRouter>)
    expect(screen.getByRole('status')).toHaveTextContent('Pod gone: galahad-c has been scaled away')
    expect(screen.queryByRole('button', { name: /Back to live/ })).toBeNull()
  })

  it('offers a back button that calls onBack', async () => {
    const onBack = vi.fn()
    render(<MemoryRouter><PodGoneNotice pod="galahad-c" onBack={onBack} /></MemoryRouter>)
    await userEvent.click(screen.getByRole('button', { name: '← Back to live' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})

describe('SessionsPage fleet states', () => {
  it('shows a spinner message while the fleet loads, and nothing else', () => {
    fleet.state = { knights: KNIGHTS, loading: true, error: null }
    renderPage()
    expect(screen.getByText('Loading fleet data...')).toBeInTheDocument()
    expect(screen.queryByLabelText('Knight')).toBeNull()
  })

  it('shows the error with a working Retry when the fleet is empty and failed', async () => {
    fleet.state = { knights: [], loading: false, error: 'boom' }
    renderPage()
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the fleet: boom')
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(fleet.refresh).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('No knights available in the fleet')).toBeNull()
  })

  it('still shows the page when the fleet reports an error but has knights', async () => {
    fleet.state = { knights: KNIGHTS, loading: false, error: 'stale' }
    renderPage()
    expect(await screen.findByLabelText('Knight')).toBeInTheDocument()
    expect(screen.queryByText(/Could not load the fleet/)).toBeNull()
  })

  it('shows the empty state when there are no knights and no error', () => {
    fleet.state = { knights: [], loading: false, error: null }
    renderPage()
    expect(screen.getByText('No knights available in the fleet')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })

  it('counts the knights in the header', async () => {
    renderPage()
    expect(await screen.findByText('(3 knights)')).toBeInTheDocument()
  })
})

describe('SessionsPage knight filter', () => {
  it('keeps the selected knight and narrows the rest by name or domain, case-insensitively', async () => {
    renderPage('/sessions?knight=lancelot')
    await screen.findByLabelText('Knight')
    const filter = screen.getByLabelText('Filter knights')
    expect(knightOptions()).toHaveLength(3)

    await userEvent.type(filter, 'GAL')
    expect(knightOptions().join('|')).toMatch(/lancelot.*galahad|galahad.*lancelot/)
    expect(knightOptions()).toHaveLength(2)

    await userEvent.clear(filter)
    await userEvent.type(filter, 'ops')
    expect(knightOptions().some(o => o.includes('bedivere'))).toBe(true)
    expect(knightOptions().some(o => o.includes('galahad'))).toBe(false)

    await userEvent.clear(filter)
    await userEvent.type(filter, 'zzz')
    expect(knightOptions()).toHaveLength(1)
    expect(knightOptions()[0]).toContain('lancelot')

    await userEvent.clear(filter)
    expect(knightOptions()).toHaveLength(3)
  })
})

describe('SessionsPage body states', () => {
  it('shows the loading message with the knight while a fetch is in flight, and no entries or tools', async () => {
    let release!: () => void
    recentGate = new Promise<void>(r => { release = r })
    renderPage()
    expect(await screen.findByText(/Querying .*galahad\.\.\./)).toBeInTheDocument()
    expect(screen.queryByText('galahad prompt')).toBeNull()
    expect(screen.queryByText(/No session entries found/)).toBeNull()
    release()
    expect(await screen.findByText('galahad prompt')).toBeInTheDocument()
    expect(screen.queryByText(/Querying/)).toBeNull()
  })

  it('does not crash the loading message for a linked knight outside the fleet', async () => {
    let release!: () => void
    recentGate = new Promise<void>(r => { release = r })
    renderPage('/sessions?knight=ghost')
    expect(await screen.findByText(/Querying .*ghost\.\.\./)).toBeInTheDocument()
    release()
    await waitFor(() => expect(screen.queryByText(/Querying/)).toBeNull())
  })

  it('shows no error banner when all is well and one when stats are down', async () => {
    renderPage()
    await screen.findByText('galahad prompt')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows a warning banner when stats are unavailable', async () => {
    statsStatus = 503
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent(/⚠️.*temporarily unavailable/)
  })

  it('shows tool stats only in the Tools view, and the entry list outside the Tree view', async () => {
    renderPage()
    await screen.findByText('galahad prompt')
    expect(screen.queryByText(/Tool Usage/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Tools' }))
    expect(await screen.findByText('Tool Usage (1 calls)')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Timeline' }))
    expect(screen.queryByText(/Tool Usage/)).toBeNull()
  })

  it('shows the tree, not the entry list, in the Tree view', async () => {
    renderPage()
    await screen.findByText('galahad prompt')
    await userEvent.click(screen.getByRole('button', { name: 'Tree' }))
    expect(await screen.findByText(/No session tree data/)).toBeInTheDocument()
    expect(screen.queryByText('galahad prompt')).toBeNull()
    expect(screen.queryByText(/No session entries found/)).toBeNull()
    expect(screen.queryByLabelText('Search entries')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Timeline' }))
    expect(await screen.findByText('galahad prompt')).toBeInTheDocument()
    expect(screen.queryByText(/No session tree data/)).toBeNull()
  })

  it('hides the tree while loading', async () => {
    renderPage()
    await screen.findByText('galahad prompt')
    let release!: () => void
    recentGate = new Promise<void>(r => { release = r })
    await userEvent.click(screen.getByRole('button', { name: 'Tree' }))
    await screen.findByText(/No session tree data/)
    await userEvent.click(screen.getByRole('button', { name: 'Timeline' }))
    expect(await screen.findByText(/Querying/)).toBeInTheDocument()
    expect(screen.queryByText(/No session tree data/)).toBeNull()
    release()
    await screen.findByText('galahad prompt')
  })
})

describe('SessionsPage empty list messages', () => {
  const onBedivere = async () => {
    renderPage('/sessions?knight=bedivere')
    await screen.findByText(/No session entries found/)
  }

  it('says no entries were found when nothing filters the list', async () => {
    await onBedivere()
    expect(screen.queryByText('No entries match your filters.')).toBeNull()
  })

  it('says no entries match when a search text is set', async () => {
    await onBedivere()
    await userEvent.type(screen.getByLabelText('Search entries'), 'x')
    expect(await screen.findByText('No entries match your filters.')).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('Search entries'))
    expect(await screen.findByText(/No session entries found/)).toBeInTheDocument()
  })

  it('says no entries match when only a type filter is set', async () => {
    await onBedivere()
    await userEvent.selectOptions(screen.getByLabelText('Filter by entry type'), 'thinking')
    expect(await screen.findByText('No entries match your filters.')).toBeInTheDocument()
  })
})

describe('SessionsPage archived and pod-gone sessions', () => {
  async function pick(value: string) {
    renderPage()
    await screen.findByText('galahad prompt')
    const picker = await screen.findByLabelText('Session')
    await userEvent.selectOptions(picker, value)
  }

  it('shows the archived banner only for a readable archived session', async () => {
    renderPage()
    await screen.findByText('galahad prompt')
    expect(screen.queryByText('📼 Replaying archived session')).toBeNull()
    await userEvent.selectOptions(await screen.findByLabelText('Session'), 'galahad-a/s-new')
    expect(await screen.findByText('📼 Replaying archived session')).toBeInTheDocument()
  })

  it('shows the pod-gone notice without the archived banner, and no tree for it', async () => {
    await pick('galahad-c/s-gone')
    expect(await screen.findByText(/Pod gone/)).toBeInTheDocument()
    expect(screen.queryByText('📼 Replaying archived session')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Tree' }))
    expect(screen.queryByText(/Tree view is available for the live session/)).toBeNull()
    expect(screen.queryByText(/No session tree data/)).toBeNull()
  })

  it('the notice\'s back button returns to the live session', async () => {
    await pick('galahad-c/s-gone')
    await screen.findByText(/Pod gone/)
    await userEvent.click(screen.getByRole('button', { name: '← Back to live' }))
    expect(await screen.findByText('galahad prompt')).toBeInTheDocument()
    expect(screen.queryByText(/Pod gone/)).toBeNull()
    expect(screen.queryByText('📼 Replaying archived session')).toBeNull()
    expect((screen.getByLabelText('Session') as HTMLSelectElement).value).toBe('live')
  })

  it('the banner\'s back button returns to the live session', async () => {
    await pick('galahad-a/s-new')
    await userEvent.click(await screen.findByRole('button', { name: '← Back to live' }))
    expect(await screen.findByText('galahad prompt')).toBeInTheDocument()
    expect(within(document.body).queryByText('📼 Replaying archived session')).toBeNull()
  })

  it('picking another session clears the pod-gone notice', async () => {
    await pick('galahad-c/s-gone')
    await screen.findByText(/Pod gone/)
    await userEvent.selectOptions(screen.getByLabelText('Session'), 'live')
    await waitFor(() => expect(screen.queryByText(/Pod gone/)).toBeNull())
    expect(await screen.findByText('galahad prompt')).toBeInTheDocument()
  })
})
