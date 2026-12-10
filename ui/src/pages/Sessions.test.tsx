import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { SessionsPage } from './Sessions'
import { formatCost, formatNumber } from '../lib/format'
import type { KnightSessionStats, SessionEntry, SessionHistoryItem } from '../hooks/useKnightSession'

vi.mock('../hooks/useFleet', () => ({
  useFleet: () => ({
    knights: [
      { name: 'galahad', domain: 'security', status: 'online' },
      { name: 'lancelot', domain: 'dev', status: 'online' },
    ],
    loading: false, error: null, refresh: () => {},
  }),
}))

const stats = (n: number, toolCalls: number, total: number, cost: number): KnightSessionStats => ({
  knight: 'k',
  session: { sessionId: 's', userMessages: 1, assistantMessages: 1, totalMessages: n, toolCalls, tokens: { input: 1, output: 1, total }, cost },
  runtime: { uptime: 1, activeTasks: 0, model: 'm' },
})
const STATS: Record<string, KnightSessionStats> = {
  galahad: stats(111, 3, 1500, 0.25),
  lancelot: stats(222, 7, 98765, 1.5),
}
const e = (over: Partial<SessionEntry> & { id: string }): SessionEntry =>
  ({ parentId: null, type: 'message', timestamp: '2026-11-24T10:00:00Z', ...over })
const LIVE: Record<string, SessionEntry[]> = {
  galahad: [e({ id: 'g1', role: 'user', text: 'galahad live prompt' })],
  lancelot: [
    e({ id: 'l1', role: 'user', text: 'lancelot live prompt' }),
    e({ id: 'l2', type: 'tool_use', toolName: 'bash', input: 'ls' }),
    e({ id: 'l3', type: 'tool_result', toolName: 'bash', output: 'README.md' }),
    e({ id: 'l4', type: 'tool_use', toolName: 'bash', input: 'pwd' }),
    e({ id: 'l5', type: 'tool_use', toolName: 'read_file', input: 'a.go' }),
  ],
}
const HISTORY: SessionHistoryItem[] = [
  { id: 's-1', pod: 'lancelot-a', runId: 'run-1', startedAt: '2026-11-24T09:00:00Z', entryCount: 2, messageCount: 2, firstPrompt: 'fix the bug', sizeBytes: null },
]
const ARCHIVED: SessionEntry[] = [
  e({ id: 'a1', role: 'user', text: 'archived prompt: fix the bug' }),
  e({ id: 'a2', type: 'tool_use', toolName: 'grep', input: 'TODO' }),
]

const urls: string[] = []
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    urls.push(url)
    const u = new URL(url, 'http://x')
    const knight = u.pathname.match(/\/api\/fleet\/([^/]+)\/session$/)?.[1] ?? ''
    switch (u.searchParams.get('type')) {
      case 'stats': return json(STATS[knight] ?? {})
      case 'recent': return json({ entries: LIVE[knight] ?? [] })
      case 'history': return json({ sessions: knight === 'lancelot' ? HISTORY : [] })
      case 'session':
        if (knight === 'lancelot' && u.searchParams.get('id') === 's-1' && u.searchParams.get('pod') === 'lancelot-a') {
          return json({ entries: ARCHIVED, total: 2, hasMore: false, startedAt: '2026-11-24T09:00:00Z' })
        }
        return new Response('not found', { status: 404 })
      default: return json({})
    }
  }))
})
afterEach(() => { vi.unstubAllGlobals(); urls.length = 0 })

const requested = (path: string, params: Record<string, string>) => urls.some(url => {
  const u = new URL(url, 'http://x')
  return u.pathname === path && Object.entries(params).every(([k, v]) => u.searchParams.get(k) === v)
})

const renderPage = () => render(<MemoryRouter initialEntries={['/sessions']}><SessionsPage /></MemoryRouter>)

async function pickLancelot() {
  renderPage()
  await screen.findByText('galahad live prompt')
  await userEvent.selectOptions(screen.getByLabelText('Knight'), 'lancelot')
  await screen.findByText('lancelot live prompt')
}

describe('SessionsPage', () => {
  it('loads the first knight\'s live session, stats and history', async () => {
    renderPage()
    expect(await screen.findByText('galahad live prompt')).toBeInTheDocument()
    expect(await screen.findByText('111')).toBeInTheDocument()
    expect(requested('/api/fleet/galahad/session', { type: 'recent', limit: '100' })).toBe(true)
    expect(requested('/api/fleet/galahad/session', { type: 'stats' })).toBe(true)
    expect(requested('/api/fleet/galahad/session', { type: 'history' })).toBe(true)
    // Galahad has no past sessions: no session picker.
    expect(screen.queryByLabelText('Session')).not.toBeInTheDocument()
  })

  it('shows the picked knight\'s transcript and stats', async () => {
    await pickLancelot()
    expect(requested('/api/fleet/lancelot/session', { type: 'recent', limit: '100' })).toBe(true)
    expect(requested('/api/fleet/lancelot/session', { type: 'stats' })).toBe(true)
    expect(requested('/api/fleet/lancelot/session', { type: 'history' })).toBe(true)
    expect(screen.queryByText('galahad live prompt')).not.toBeInTheDocument()

    const card = (label: string) => screen.getByText(label).parentElement!.parentElement!
    await waitFor(() => expect(card('Messages')).toHaveTextContent('222'))
    expect(card('Tool Calls')).toHaveTextContent('7')
    expect(card('Tokens')).toHaveTextContent(formatNumber(98765))
    expect(card('Cost')).toHaveTextContent(formatCost(1.5))
  })

  it('replays a picked past session from its own pod', async () => {
    await pickLancelot()
    const picker = await screen.findByLabelText('Session')
    await userEvent.selectOptions(picker, 'lancelot-a/s-1')

    expect(await screen.findByText('archived prompt: fix the bug')).toBeInTheDocument()
    expect(requested('/api/fleet/lancelot/session', { type: 'session', id: 's-1', pod: 'lancelot-a', limit: '300' })).toBe(true)
    expect(screen.queryByText('lancelot live prompt')).not.toBeInTheDocument()
    expect(screen.getByText('📼 Replaying archived session')).toBeInTheDocument()
    expect(screen.getByText('2 entries')).toBeInTheDocument()
    // Live stats are hidden while replaying.
    expect(screen.queryByText('Messages')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: '← Back to live' }))
    expect(await screen.findByText('lancelot live prompt')).toBeInTheDocument()
  })

  it('counts tool calls by name in the Tools view', async () => {
    await pickLancelot()
    await userEvent.click(screen.getByRole('button', { name: 'Tools' }))

    expect(await screen.findByText('Tool Usage (3 calls)')).toBeInTheDocument()
    const chips = screen.getByText('Tool Usage (3 calls)').nextElementSibling as HTMLElement
    expect(Array.from(chips.children).map(c => c.textContent)).toEqual(['bash ×2', 'read_file ×1'])
    // Only tool entries are listed; the prompt is hidden.
    expect(screen.queryByText('lancelot live prompt')).not.toBeInTheDocument()
  })

  it('filters the transcript by search text', async () => {
    await pickLancelot()
    await userEvent.type(screen.getByLabelText('Search entries'), 'README')
    expect(screen.queryByText('lancelot live prompt')).not.toBeInTheDocument()
    const cards = screen.getAllByRole('button', { expanded: false })
    expect(cards).toHaveLength(1)
    await userEvent.click(cards[0])
    expect(screen.getByText('README.md')).toBeInTheDocument()
  })

  it('compares every knight\'s session stats, highest cost first', async () => {
    await pickLancelot()
    expect(screen.queryByText('📊 Fleet Performance Comparison')).not.toBeInTheDocument()
    urls.length = 0
    await userEvent.click(screen.getByRole('button', { name: /Fleet Comparison/ }))

    const heading = await screen.findByText('📊 Fleet Performance Comparison')
    expect(requested('/api/fleet/galahad/session', { type: 'stats' })).toBe(true)
    expect(requested('/api/fleet/lancelot/session', { type: 'stats' })).toBe(true)
    const panel = heading.parentElement as HTMLElement
    const rows = Array.from(within(panel).getAllByText(/tools ·/))
    expect(rows.map(r => r.textContent)).toEqual([
      `${formatCost(1.5)} · 7 tools · ${formatNumber(98765)} tokens`,
      `${formatCost(0.25)} · 3 tools · ${formatNumber(1500)} tokens`,
    ])
    expect(within(panel).getByText(/lancelot/)).toBeInTheDocument()
    expect(within(panel).getByText(/galahad/)).toBeInTheDocument()
  })
})
