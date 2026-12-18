import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ArchitecturePage } from './Architecture'
import { apiGet } from '../lib/api'
import type { Knight } from '../hooks/useFleet'

vi.mock('../lib/api', () => ({ apiGet: vi.fn() }))

let knights: Knight[] = []
let knightsLoading = false
vi.mock('../hooks/useFleet', () => ({
  useFleet: () => ({ knights, loading: knightsLoading, error: null, refresh: vi.fn() }),
}))

const mockApiGet = vi.mocked(apiGet)

function knight(name: string, status: Knight['status']): Knight {
  return { name, domain: 'x', status, ready: true, restarts: 0, age: '1h', image: 'i', labels: {} }
}

function mockApi(rt: unknown, ms: unknown) {
  mockApiGet.mockImplementation((url: string) => {
    const v = url === '/api/roundtables' ? rt : ms
    return v instanceof Error ? Promise.reject(v) : Promise.resolve(v as never)
  })
}

const renderPage = () => render(<MemoryRouter><ArchitecturePage /></MemoryRouter>)

beforeEach(() => {
  vi.clearAllMocks()
  knights = [knight('galahad', 'online'), knight('kay', 'offline')]
  knightsLoading = false
})

describe('ArchitecturePage', () => {
  it('shows the spinner while loading', () => {
    mockApiGet.mockImplementation(() => new Promise(() => {}))
    renderPage()
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.getByText('Loading architecture data…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Refresh/ })).toBeDisabled()
  })

  it('renders live stats when both endpoints succeed', async () => {
    mockApi(
      [{ name: 'a', natsPrefix: 'fleet-a' }, { name: 'b', natsPrefix: 'fleet-b' }, { name: 'c', natsPrefix: 'fleet-a' }],
      [{ phase: 'Running' }, { phase: 'Succeeded' }, { phase: 'Failed' }, { phase: 'Expired' }],
    )
    renderPage()
    expect(await screen.findByText('3 RoundTables')).toBeInTheDocument()
    expect(screen.getByText('Streams: fleet-a, fleet-b')).toBeInTheDocument()
    expect(screen.getByText('1 active / 4 total missions')).toBeInTheDocument()
    expect(screen.getByText('Knights (2 agents)')).toBeInTheDocument()
    expect(screen.getByText('1 online')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText('Loading architecture data…')).toBeNull()
  })

  it('shows the API as connected and reports a missing NATS prefix', async () => {
    mockApi([{ name: 'a' }], [])
    renderPage()
    expect(await screen.findByText('Connected')).toBeInTheDocument()
    expect(screen.getByText('no NATS prefix reported')).toBeInTheDocument()
    expect(screen.queryByText(/fleet-\*/)).toBeNull()
    expect(screen.queryByText('Running')).toBeNull()
  })

  it('shows the API as unreachable when both endpoints fail', async () => {
    mockApi(new Error('rt down'), new Error('missions down'))
    renderPage()
    expect(await screen.findByText('Unreachable')).toBeInTheDocument()
    expect(screen.queryByText('Connected')).toBeNull()
  })

  it('does not show version numbers in the tech stack', async () => {
    mockApi([], [])
    renderPage()
    await screen.findByText('Tech Stack')
    expect(screen.getByText('React + TypeScript')).toBeInTheDocument()
    expect(screen.queryByText(/React 1\d|Go 1\.\d/)).toBeNull()
  })

  it('still renders and shows a banner when one endpoint fails', async () => {
    mockApi([{ name: 'a', natsPrefix: 'fleet-a' }], new Error('missions down'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load architecture data: missions down')
    expect(screen.getByText('1 RoundTable')).toBeInTheDocument()
    expect(screen.getByText('0 active / 0 total missions')).toBeInTheDocument()
    expect(screen.getByText('Data Flow')).toBeInTheDocument()
  })

  it('uses a generic message for a non-Error rejection', async () => {
    mockApiGet.mockImplementation((url: string) =>
      url === '/api/roundtables' ? Promise.reject('nope') : Promise.resolve([] as never))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Unknown error')
  })

  it('refetches on refresh and clears the banner', async () => {
    mockApi([], new Error('boom'))
    renderPage()
    await screen.findByRole('alert')
    expect(mockApiGet).toHaveBeenCalledTimes(2)

    mockApi([], [])
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }))
    await waitFor(() => expect(mockApiGet).toHaveBeenCalledTimes(4))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('fetches the roundtables and missions endpoints', async () => {
    mockApi([], [])
    renderPage()
    await screen.findByText('Connected')
    expect(mockApiGet.mock.calls.map(c => c[0]).sort()).toEqual(['/api/missions', '/api/roundtables'])
  })

  it('counts only online knights', async () => {
    knights = [knight('a', 'online'), knight('b', 'online'), knight('c', 'offline')]
    mockApi([], [])
    renderPage()
    expect(await screen.findByText('2 online')).toBeInTheDocument()
    expect(screen.getByText('Knights (3 agents)')).toBeInTheDocument()
  })

  it('renders every component card with its text, link and colours', async () => {
    mockApi([], [])
    renderPage()
    await screen.findByText('Connected')
    const cards: Array<[string, string, string, string | null, string]> = [
      ['Dashboard UI', 'React SPA — observability & control plane', 'text-blue-400 border-blue-500/30 bg-blue-500/10', '/', 'You are here'],
      ['Dashboard API', 'Go API — proxies K8s & NATS to the UI', 'text-green-400 border-green-500/30 bg-green-500/10', null, 'Connected'],
      ['Kubernetes API', 'Cluster state — pods, CRDs (Missions, Chains, RoundTables)', 'text-purple-400 border-purple-500/30 bg-purple-500/10', '/missions?tab=tables', '0 RoundTables'],
      ['NATS / JetStream', 'Message bus — tasks, results, mission events', 'text-yellow-400 border-yellow-500/30 bg-yellow-500/10', null, 'no NATS prefix reported'],
      ['RoundTable Operator', 'Manages Missions, Chains, and RoundTable CRDs', 'text-roundtable-gold border-roundtable-gold/30 bg-roundtable-gold/10', '/missions', '0 active / 0 total missions'],
      ['Knights (2 agents)', 'AI agents — execute tasks, report results', 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10', '/fleet', '1 online'],
    ]
    for (const [label, desc, color, link, stats] of cards) {
      const card = screen.getByRole('heading', { name: label }).closest('a, div.rounded-xl') as HTMLElement
      expect(card).toHaveTextContent(desc)
      expect(card).toHaveTextContent(stats)
      expect(card).toHaveClass(...color.split(' '), 'rounded-xl', 'border', 'p-5', 'block')
      if (link) {
        expect(card.tagName).toBe('A')
        expect(card).toHaveAttribute('href', link)
        expect(card).toHaveClass('cursor-pointer')
      } else {
        expect(card.tagName).toBe('DIV')
        expect(card).not.toHaveClass('cursor-pointer')
      }
    }
  })

  it('lists each card\'s connections by label', async () => {
    mockApi([], [])
    renderPage()
    await screen.findByText('Connected')
    const chips = (label: string) =>
      Array.from(screen.getByRole('heading', { name: label }).closest('a, div.rounded-xl')!.querySelectorAll('span.rounded-full'))
        .map(e => e.textContent)
    expect(chips('Dashboard UI')).toEqual(['→ Dashboard API'])
    expect(chips('Dashboard API')).toEqual(['→ NATS / JetStream', '→ Kubernetes API'])
    expect(chips('Kubernetes API')).toEqual(['→ Knights', '→ RoundTable Operator'])
    expect(chips('NATS / JetStream')).toEqual(['→ Knights'])
    expect(chips('RoundTable Operator')).toEqual(['→ Kubernetes API', '→ NATS / JetStream'])
    expect(chips('Knights (2 agents)')).toEqual(['→ NATS / JetStream'])
  })

  it('numbers and words the data flow steps', async () => {
    mockApi([], [])
    renderPage()
    await screen.findByText('Data Flow')
    const rows = [
      ['1.', 'Missions', 'are created as Kubernetes CRDs, dispatched by the operator'],
      ['2.', 'Chains', 'define multi-step workflows with dependencies between knights'],
      ['3.', 'Tasks', 'are published to NATS subjects, routed to the right knight by domain'],
      ['4.', 'Results', 'flow back through NATS and are persisted in JetStream'],
      ['5.', 'This Dashboard', 'observes everything via the Go API (K8s + NATS proxy)'],
    ]
    const items = screen.getByText('Data Flow').parentElement!.querySelectorAll('.items-start')
    expect(items).toHaveLength(5)
    rows.forEach(([n, title, desc], i) => {
      expect(items[i].querySelector('span')).toHaveTextContent(n)
      expect(items[i].querySelector('strong')).toHaveTextContent(title)
      expect(items[i].querySelector('p')).toHaveTextContent(`${title} ${desc}`)
    })
  })

  it('keeps the cards and Connected while a refresh is in flight', async () => {
    mockApi([{ name: 'a' }], [{ phase: 'Running' }])
    renderPage()
    await screen.findByText('1 RoundTable')
    mockApiGet.mockImplementation(() => new Promise(() => {}))
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }))
    expect(screen.getByText('1 RoundTable')).toBeInTheDocument()
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.queryByRole('status')).toBeNull()
  })
})
