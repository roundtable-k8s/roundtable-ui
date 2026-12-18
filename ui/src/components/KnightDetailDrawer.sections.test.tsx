import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { KnightDetailDrawer } from './KnightDetailDrawer'
import type { Knight } from '../hooks/useFleet'
import type { CardEntry } from '../lib/cards'

const k = (name: string, over: Partial<Knight> = {}): Knight => ({
  name, domain: 'dev', status: 'online', ready: true, restarts: 0, age: '1h', image: 'img', labels: {}, ...over,
})
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const pending = () => new Promise<Response>(() => {})

interface Backend {
  detail?: () => Promise<Response>
  stats?: () => Promise<Response>
  recent?: () => Promise<Response>
}
const fetchMock = vi.fn()
const callsTo = (re: RegExp) => fetchMock.mock.calls.filter(([u]) => re.test(String(u))).length

function backend(b: Backend) {
  fetchMock.mockImplementation((url: string) => {
    if (/^\/api\/fleet\/[^/]+$/.test(url)) return (b.detail ?? pending)()
    if (/\/session\?type=stats/.test(url)) return (b.stats ?? pending)()
    if (/\/session\?type=recent/.test(url)) return (b.recent ?? (() => Promise.resolve(json({ entries: [] }))))()
    return pending()
  })
}

const ui = (knight: Knight, card?: CardEntry) => (
  <MemoryRouter><KnightDetailDrawer knight={knight} onClose={() => {}} card={card} /></MemoryRouter>
)

/** Render with a detail record the API answers; resolves once it is loaded. */
async function withDetail(detail: Partial<Knight>, knight = k('kay'), extra: Backend = {}) {
  backend({ detail: () => Promise.resolve(json({ ...knight, ...detail })), ...extra })
  const view = render(ui(knight))
  await waitFor(() => expect(screen.queryByText('Loading details...')).not.toBeInTheDocument())
  // let the detail state commit
  await waitFor(() => expect(callsTo(/^\/api\/fleet\/kay$/)).toBeGreaterThan(0))
  await tick()
  return view
}
const tick = () => new Promise<void>((r) => setTimeout(r, 0))

const noSession = { knight: 'kay', session: null, runtime: { uptime: 90, activeTasks: 2, model: 'm-1' } }
const session = { sessionId: 's', userMessages: 3, assistantMessages: 4, toolCalls: 5, totalMessages: 7, tokens: { input: 10, output: 20, total: 30 }, cost: 0.5 }
const entry = { id: 'e1', parentId: null, type: 'message', timestamp: '2026-01-01T00:00:00Z', role: 'user', text: 'hello knight' }

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

describe('KnightDetailDrawer loading and errors', () => {
  it('shows Querying knight while stats load and hides it afterwards', async () => {
    let resolveStats!: (r: Response) => void
    backend({ stats: () => new Promise((r) => { resolveStats = r }) })
    render(ui(k('kay')))
    expect(await screen.findByText('Querying knight...')).toBeInTheDocument()
    expect(screen.queryByText('No session data available')).not.toBeInTheDocument()
    resolveStats(json(noSession))
    await waitFor(() => expect(screen.queryByText('Querying knight...')).not.toBeInTheDocument())
    expect(screen.getByText('No session data available')).toBeInTheDocument()
  })

  it('shows the session error and no empty-session notice when stats fail', async () => {
    backend({ stats: () => Promise.resolve(new Response('{}', { status: 503 })) })
    render(ui(k('kay')))
    expect(await screen.findByText(/Session data is temporarily unavailable/)).toBeInTheDocument()
    expect(screen.getByText('Knight may not have introspection enabled yet')).toBeInTheDocument()
    expect(screen.queryByText('No session data available')).not.toBeInTheDocument()
    expect(screen.queryByText('Querying knight...')).not.toBeInTheDocument()
  })

  it('shows no error banner and no loading text for a healthy knight', async () => {
    backend({ stats: () => Promise.resolve(json({ knight: 'kay', session, runtime: noSession.runtime })) })
    render(ui(k('kay')))
    expect(await screen.findByText('Session Stats')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Knight may not have introspection enabled yet')).not.toBeInTheDocument()
    expect(screen.queryByText('No session data available')).not.toBeInTheDocument()
  })

  it('shows Loading details while the first detail request is in flight', async () => {
    backend({})
    render(ui(k('kay')))
    expect(await screen.findByText('Loading details...')).toBeInTheDocument()
  })

  it('does not show Loading details once the detail request failed', async () => {
    backend({ detail: () => Promise.reject(new TypeError('boom')) })
    render(ui(k('kay')))
    expect(await screen.findByText(/Could not load the knight's details: boom/)).toBeInTheDocument()
    expect(screen.queryByText('Loading details...')).not.toBeInTheDocument()
  })

  it('does not show Loading details during a refresh of loaded details', async () => {
    let calls = 0
    backend({ detail: () => (++calls === 1 ? Promise.resolve(json(k('kay', { model: 'm-1' }))) : pending()) })
    render(ui(k('kay')))
    expect(await screen.findByText('Configuration')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(calls).toBe(2))
    expect(screen.queryByText('Loading details...')).not.toBeInTheDocument()
  })

  it('keeps showing loaded details when a refresh fails, without a banner', async () => {
    let calls = 0
    backend({ detail: () => (++calls === 1 ? Promise.resolve(json(k('kay', { model: 'm-1' }))) : Promise.reject(new TypeError('refresh down'))) })
    render(ui(k('kay')))
    expect(await screen.findByText('Configuration')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(calls).toBe(2))
    await tick()
    expect(screen.queryByText(/Could not load the knight's details/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(screen.getByText('Configuration')).toBeInTheDocument()
  })

  it('Refresh refetches the details, the stats and the recent activity', async () => {
    backend({})
    render(ui(k('kay')))
    await waitFor(() => expect(callsTo(/session\?type=recent/)).toBe(1))
    expect(callsTo(/^\/api\/fleet\/kay$/)).toBe(1)
    expect(callsTo(/session\?type=stats/)).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(callsTo(/session\?type=recent/)).toBe(2))
    expect(callsTo(/^\/api\/fleet\/kay$/)).toBe(2)
    expect(callsTo(/session\?type=stats/)).toBe(2)
  })
})

describe('KnightDetailDrawer configuration and performance sections', () => {
  it.each([
    ['model', { model: 'opus' }],
    ['runtime', { runtime: 'sandbox' }],
    ['a zero concurrency', { concurrency: 0 }],
    ['a task timeout', { taskTimeoutSeconds: 60 }],
    ['suspend', { suspend: true }],
  ])('shows Configuration for %s alone', async (_n, detail) => {
    await withDetail(detail as Partial<Knight>)
    expect(screen.getByText('Configuration')).toBeInTheDocument()
  })

  it('omits Configuration when the detail has none of its fields', async () => {
    await withDetail({ concurrency: undefined })
    expect(screen.queryByText('Configuration')).not.toBeInTheDocument()
  })

  it('omits Configuration before the detail loads', async () => {
    backend({})
    render(ui(k('kay', { model: 'only-on-list' })))
    await screen.findByText('Loading details...')
    expect(screen.queryByText('Configuration')).not.toBeInTheDocument()
  })

  it.each([
    ['zero tasks completed', { tasksCompleted: 0 }, 'Completed'],
    ['zero tasks failed', { tasksFailed: 0 }, 'Failed'],
    ['a total cost', { totalCost: '1.25' }, 'Total Cost'],
  ])('shows Performance for %s alone', async (_n, detail, label) => {
    await withDetail(detail as Partial<Knight>)
    expect(screen.getByText('Performance')).toBeInTheDocument()
    expect(screen.getAllByText(label).length).toBeGreaterThan(0)
  })

  it('omits Performance when the detail has no task counters or cost', async () => {
    await withDetail({})
    expect(screen.queryByText('Performance')).not.toBeInTheDocument()
  })
})

describe('KnightDetailDrawer skills, pods, conditions and generated skills', () => {
  it('shows the list skills before the detail loads, then the detail skills', async () => {
    let resolveDetail!: (r: Response) => void
    backend({ detail: () => new Promise((r) => { resolveDetail = r }) })
    render(ui(k('kay', { skillsList: ['list-skill'] })))
    expect(await screen.findByText('Skills (1)')).toBeInTheDocument()
    expect(screen.getByText('list-skill')).toBeInTheDocument()
    resolveDetail(json(k('kay', { skillsList: ['detail-a', 'detail-b'] })))
    expect(await screen.findByText('Skills (2)')).toBeInTheDocument()
    expect(screen.getByText('detail-a')).toBeInTheDocument()
    expect(screen.queryByText('list-skill')).not.toBeInTheDocument()
  })

  it('falls back to the list skills when the detail has none', async () => {
    await withDetail({ model: 'm' }, k('kay', { skillsList: ['list-skill'] }))
    expect(screen.getByText('Skills (1)')).toBeInTheDocument()
    expect(screen.getByText('list-skill')).toBeInTheDocument()
  })

  it('omits Skills when there are none', async () => {
    await withDetail({ skillsList: [] })
    expect(screen.queryByText(/^Skills \(/)).not.toBeInTheDocument()
  })

  it('omits Skills when neither the detail nor the fleet entry has a skills list', async () => {
    await withDetail({})
    expect(screen.queryByText(/^Skills \(/)).not.toBeInTheDocument()
  })

  it('shows Pods for scaling alone and for pods alone, not for neither', async () => {
    const { unmount } = await withDetail({ scaling: { autoscaled: false, minReplicas: 1, maxReplicas: 1, currentReplicas: 1, readyReplicas: 1 } })
    expect(screen.getByRole('heading', { name: 'Pods' })).toBeInTheDocument()
    unmount()
    const second = await withDetail({ pods: [] })
    expect(screen.getByRole('heading', { name: 'Pods' })).toBeInTheDocument()
    second.unmount()
    await withDetail({})
    expect(screen.queryByRole('heading', { name: 'Pods' })).not.toBeInTheDocument()
  })

  it('omits Conditions when the list is empty', async () => {
    await withDetail({ conditions: [] })
    expect(screen.queryByText('Conditions')).not.toBeInTheDocument()
  })

  it('shows Conditions when there are some', async () => {
    await withDetail({ conditions: [{ type: 'Ready', status: 'True' }] })
    expect(screen.getByText('Conditions')).toBeInTheDocument()
  })

  it('shows Generated Skills only when the detail has some', async () => {
    const { unmount } = await withDetail({ generatedSkills: [] })
    expect(screen.queryByText(/Generated Skills/)).not.toBeInTheDocument()
    unmount()
    await withDetail({ generatedSkills: [{ name: 'gen-one', content: 'body' }] })
    expect(screen.getByText('Generated Skills (1)')).toBeInTheDocument()
    expect(screen.getByText('gen-one')).toBeInTheDocument()
  })

  it('shows the card load against the detail concurrency, else the list concurrency', async () => {
    const card: CardEntry = { table: 't', knight: 'kay', live: true, stats: { activeTasks: 1 }, card: { skills: [], roundtable: {} } as CardEntry['card'] }
    let resolveDetail!: (r: Response) => void
    backend({ detail: () => new Promise((r) => { resolveDetail = r }) })
    render(ui(k('kay', { concurrency: 3 }), card))
    expect(await screen.findByText('1 / 3 active')).toBeInTheDocument()
    resolveDetail(json(k('kay', { concurrency: 5 })))
    expect(await screen.findByText('1 / 5 active')).toBeInTheDocument()
  })

  it('shows the card load with an unknown max when neither concurrency is set', async () => {
    const card: CardEntry = { table: 't', knight: 'kay', live: true, stats: { activeTasks: 1 }, card: { skills: [], roundtable: {} } as CardEntry['card'] }
    backend({})
    render(ui(k('kay'), card))
    expect(await screen.findByText('1 / ? active')).toBeInTheDocument()
  })
})

describe('KnightDetailDrawer session sections', () => {
  it('shows Session Stats and Runtime when the knight answers with a session', async () => {
    backend({ stats: () => Promise.resolve(json({ knight: 'kay', session, runtime: noSession.runtime })) })
    render(ui(k('kay')))
    expect(await screen.findByText('Session Stats')).toBeInTheDocument()
    expect(screen.getByText('m-1')).toBeInTheDocument()
  })

  it('omits Session Stats when the session is null', async () => {
    backend({ stats: () => Promise.resolve(json(noSession)) })
    render(ui(k('kay')))
    expect(await screen.findByText('No session data available')).toBeInTheDocument()
    expect(screen.queryByText('Session Stats')).not.toBeInTheDocument()
  })

  it('shows Recent Activity for entries, hides it for none', async () => {
    backend({ stats: () => Promise.resolve(json(noSession)), recent: () => Promise.resolve(json({ entries: [entry] })) })
    const { unmount } = render(ui(k('kay')))
    expect(await screen.findByText(/Recent Activity \(1 entries\)/)).toBeInTheDocument()
    unmount()

    backend({ stats: () => Promise.resolve(json(noSession)) })
    render(ui(k('kay')))
    expect(await screen.findByText('No session data available')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Loading activity...')).not.toBeInTheDocument())
    expect(screen.queryByText(/Recent Activity/)).not.toBeInTheDocument()
  })

  it('shows Recent Activity for a session even without entries', async () => {
    backend({ stats: () => Promise.resolve(json({ knight: 'kay', session, runtime: noSession.runtime })) })
    render(ui(k('kay')))
    expect(await screen.findByText(/Recent Activity/)).toBeInTheDocument()
  })
})

describe('KnightDetailDrawer pod logs', () => {
  it('starts collapsed, toggles open and closed', async () => {
    backend({})
    render(ui(k('kay')))
    const toggle = screen.getByRole('button', { name: /Pod Logs/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => expect(callsTo(/pods|logs/)).toBeGreaterThan(0))
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })

  it('does not request pod logs while collapsed', async () => {
    backend({})
    render(ui(k('kay')))
    await waitFor(() => expect(callsTo(/session\?type=recent/)).toBe(1))
    expect(callsTo(/logs/)).toBe(0)
  })

  it('collapses the logs when another knight is opened', () => {
    backend({})
    const { rerender } = render(ui(k('kay')))
    fireEvent.click(screen.getByRole('button', { name: /Pod Logs/ }))
    expect(screen.getByRole('button', { name: /Pod Logs/ })).toHaveAttribute('aria-expanded', 'true')
    rerender(ui(k('bors')))
    expect(screen.getByRole('button', { name: /Pod Logs/ })).toHaveAttribute('aria-expanded', 'false')
  })
})
