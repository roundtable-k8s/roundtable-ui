import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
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

// A card is a link when it has a destination, otherwise a plain block around its heading.
function cardOf(label: string, link: string | null): HTMLElement {
  const heading = screen.getByRole('heading', { name: label })
  return (link ? heading.closest('a') : heading.parentElement!.parentElement) as HTMLElement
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
      [{ phase: 'Running' }, { phase: 'Running' }, { phase: 'Pending' }, { phase: 'Succeeded' }, { phase: 'Failed' }, { phase: 'Expired' }],
    )
    renderPage()
    expect(await screen.findByText('3 RoundTables')).toBeInTheDocument()
    expect(screen.getByText('Streams: fleet-a, fleet-b')).toBeInTheDocument()
    expect(screen.getByText('3 active / 6 total missions')).toBeInTheDocument()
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
    // the endpoint that answered is enough for the API card to say Connected
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.queryByText('Unreachable')).toBeNull()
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

  it('renders every component card with its text and link', async () => {
    mockApi([], [])
    renderPage()
    await screen.findByText('Connected')
    const cards: Array<[string, string, string | null, string]> = [
      ['Dashboard UI', 'React SPA — observability & control plane', '/', 'You are here'],
      ['Dashboard API', 'Go API — proxies K8s & NATS to the UI', null, 'Connected'],
      ['Kubernetes API', 'Cluster state — pods, CRDs (Missions, Chains, RoundTables)', '/missions?tab=tables', '0 RoundTables'],
      ['NATS / JetStream', 'Message bus — tasks, results, mission events', null, 'no NATS prefix reported'],
      ['RoundTable Operator', 'Manages Missions, Chains, and RoundTable CRDs', '/missions', '0 active / 0 total missions'],
      ['Knights (2 agents)', 'AI agents — execute tasks, report results', '/fleet', '1 online'],
    ]
    for (const [label, desc, link, stats] of cards) {
      const card = cardOf(label, link)
      expect(card).toHaveTextContent(desc)
      expect(card).toHaveTextContent(stats)
      if (link) {
        expect(card.tagName).toBe('A')
        expect(card).toHaveAttribute('href', link)
      } else {
        expect(card.tagName).toBe('DIV')
      }
    }
  })

  it('lists each card\'s connections by label', async () => {
    mockApi([], [])
    renderPage()
    await screen.findByText('Connected')
    const chips = (label: string, link: string | null) =>
      within(cardOf(label, link)).queryAllByText(/^→/).map(e => e.textContent)
    expect(chips('Dashboard UI', '/')).toEqual(['→ Dashboard API'])
    expect(chips('Dashboard API', null)).toEqual(['→ NATS / JetStream', '→ Kubernetes API'])
    expect(chips('Kubernetes API', '/missions?tab=tables')).toEqual(['→ Knights', '→ RoundTable Operator'])
    expect(chips('NATS / JetStream', null)).toEqual(['→ Knights'])
    expect(chips('RoundTable Operator', '/missions')).toEqual(['→ Kubernetes API', '→ NATS / JetStream'])
    expect(chips('Knights (2 agents)', '/fleet')).toEqual(['→ NATS / JetStream'])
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
    const numbers = screen.getAllByText(/^\d\.$/)
    expect(numbers.map(e => e.textContent)).toEqual(rows.map(r => r[0]))
    rows.forEach(([n, title, desc], i) => {
      const row = numbers[i].parentElement!
      expect(row).toHaveTextContent(`${n}${title} ${desc}`)
      expect(within(row).getByText(title)).toBeInTheDocument()
    })
  })

  it('shows the cards and a disabled Refresh while one endpoint is still pending', async () => {
    mockApiGet.mockImplementation((url: string) =>
      url === '/api/roundtables' ? new Promise(() => {}) : Promise.resolve([{ phase: 'Running' }] as never))
    renderPage()
    expect(await screen.findByText('1 active / 1 total missions')).toBeInTheDocument()
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('button', { name: /Refresh/ })).toBeDisabled()
  })
})
