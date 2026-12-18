import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { PodsPanel } from './PodsPanel'
import { ReplicaDots } from './ReplicaDots'
import { KnightCard } from './KnightCard'
import type { Knight, KnightPod } from '../hooks/useFleet'

const pod = (o: Partial<KnightPod>): KnightPod => ({ name: 'galahad-a', node: 'node-1', phase: 'Running', ready: true, restarts: 0, age: '5m', draining: false, ...o })
const base: Knight = { name: 'galahad', domain: 'security', status: 'online', ready: true, restarts: 0, age: '1h', image: 'img', labels: {} }
const scaling = { autoscaled: true, minReplicas: 0, maxReplicas: 5, desiredReplicas: 3, currentReplicas: 3, readyReplicas: 2 }

describe('PodsPanel', () => {
  it('shows scaling summary and three pods with node, restarts, usage bars and draining', () => {
    const k: Knight = { ...base, scaling, pods: [
      pod({ name: 'galahad-a', cpu: '500m', cpuLimit: '1', memory: '128Mi', memoryLimit: '256Mi', restarts: 2, lastTerminationReason: 'OOMKilled' }),
      pod({ name: 'galahad-b', node: 'node-2', ready: false, phase: 'Pending' }),
      pod({ name: 'galahad-c', draining: true }),
    ] }
    render(<MemoryRouter><PodsPanel knight={k} /></MemoryRouter>)
    expect(screen.getByText('Autoscaled')).toBeInTheDocument()
    expect(screen.getByText('min 0 / max 5')).toBeInTheDocument()
    expect(screen.getByText('desired 3')).toBeInTheDocument()
    expect(screen.getByText('node-2')).toBeInTheDocument()
    expect(screen.getByText('OOMKilled')).toBeInTheDocument()
    expect(screen.getByText('Draining')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'galahad-a CPU' })).toHaveAttribute('aria-valuenow', '50')
    expect(screen.getByRole('progressbar', { name: 'galahad-a memory' })).toHaveAttribute('aria-valuenow', '50')
    expect(screen.getAllByRole('link', { name: 'Tasks' })).toHaveLength(3)
  })

  it('notes missing metrics but still lists pods', () => {
    render(<MemoryRouter><PodsPanel knight={{ ...base, pods: [pod({})] }} /></MemoryRouter>)
    expect(screen.getByText(/metrics-server/)).toBeInTheDocument()
    expect(screen.getByText('galahad-a')).toBeInTheDocument()
  })

  it('shows scaled to zero message', () => {
    render(<MemoryRouter><PodsPanel knight={{ ...base, status: 'scaled-to-zero', pods: [], scaling: { ...scaling, currentReplicas: 0, readyReplicas: 0, desiredReplicas: 0 } }} /></MemoryRouter>)
    expect(screen.getByText(/Scaled to zero/)).toBeInTheDocument()
  })

  it('shows the no-pods message, not scaled-to-zero, and no table or metrics note when there are no pods', () => {
    render(<MemoryRouter><PodsPanel knight={base} /></MemoryRouter>)
    expect(screen.getByText('No pods.')).toBeInTheDocument()
    expect(screen.queryByText(/Scaled to zero/)).toBeNull()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText(/metrics-server/)).toBeNull()
  })

  it('lists the pod table headers in order', () => {
    render(<MemoryRouter><PodsPanel knight={{ ...base, pods: [pod({})] }} /></MemoryRouter>)
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Pod', 'Node', 'CPU', 'Memory', 'Restarts', 'Links'])
  })

  it('shows fixed replicas, a dash for unknown desired replicas, and no last-scaled line without a time', () => {
    render(<MemoryRouter><PodsPanel knight={{ ...base, scaling: { ...scaling, autoscaled: false, desiredReplicas: undefined } }} /></MemoryRouter>)
    expect(screen.getByText('Fixed replicas')).toBeInTheDocument()
    expect(screen.getByText('desired —')).toBeInTheDocument()
    expect(screen.queryByText(/last scaled/)).toBeNull()
  })

  it('shows how long ago the last scale happened', () => {
    render(<MemoryRouter><PodsPanel knight={{ ...base, scaling: { ...scaling, lastScaleTime: new Date(Date.now() - 120_000).toISOString() } }} /></MemoryRouter>)
    expect(screen.getByText('last scaled 2m ago')).toBeInTheDocument()
  })

  it('renders the row text, node dash, CPU and memory with and without limits, restart reasons and links', () => {
    const k: Knight = { ...base, pods: [
      pod({ name: 'galahad-a', node: '', cpu: '500m', cpuLimit: '1', memory: '128Mi', memoryLimit: '256Mi', restarts: 2, lastTerminationReason: 'OOMKilled' }),
      pod({ name: 'galahad-b', cpu: '250m', memory: '64Mi', lastTerminationReason: 'Error' }),
      pod({ name: 'galahad-c', ready: false, phase: 'Pending' }),
      pod({ name: 'galahad-d', ready: true }),
    ] }
    render(<MemoryRouter><PodsPanel knight={k} /></MemoryRouter>)
    const rows = screen.getAllByRole('row').slice(1)
    const cells = rows.map((r) => within(r).getAllByRole('cell'))
    expect(cells[0][1].textContent).toBe('—')
    expect(cells[0][2].textContent).toBe('500m / 1')
    expect(cells[0][3].textContent).toBe('128Mi / 256Mi')
    expect(cells[1][2].textContent).toBe('250m—')
    expect(cells[1][3].textContent).toBe('64Mi—')
    expect(cells[1][4].textContent).toBe('0Error')
    expect(cells[0][4].textContent).toBe('2OOMKilled')
    expect(screen.getByText('OOMKilled')).toHaveClass('text-red-400')
    expect(screen.getByText('Error')).toHaveClass('text-gray-400')
    expect(cells[1][4].querySelector('.text-red-400')).toBeNull()
    expect(cells[3][4].querySelector('div')).toBeNull()
    expect(screen.getByText('Pending · 5m')).toBeInTheDocument()
    expect(screen.getAllByText('Ready · 5m')).toHaveLength(3)
    expect(within(cells[1][5]).getByRole('link', { name: 'Session' })).toHaveAttribute('href', '/sessions?knight=galahad&pod=galahad-b')
    expect(within(cells[1][5]).getByRole('link', { name: 'Tasks' })).toHaveAttribute('href', '/live?knight=galahad')
  })

  it('draws usage bars: width is the usage share capped at 100%', () => {
    const k: Knight = { ...base, pods: [
      pod({ name: 'half', cpu: '500m', cpuLimit: '1' }),
      pod({ name: 'over', cpu: '2', cpuLimit: '1' }),
    ] }
    render(<MemoryRouter><PodsPanel knight={k} /></MemoryRouter>)
    const half = screen.getByRole('progressbar', { name: 'half CPU' })
    expect(half).toHaveAttribute('aria-valuenow', '50')
    expect(half.firstElementChild).toHaveStyle({ width: '50%' })
    expect(half.firstElementChild).toHaveClass('h-full', 'rounded', 'bg-green-500')
    const over = screen.getByRole('progressbar', { name: 'over CPU' })
    expect(over).toHaveAttribute('aria-valuenow', '200')
    expect(over.firstElementChild).toHaveStyle({ width: '100%' })
  })

  it('colours the bar red from 90%, yellow from 70%, green below, with exact boundaries', () => {
    const fillFor = (memory: string) => {
      const { unmount } = render(<MemoryRouter><PodsPanel knight={{ ...base, pods: [pod({ name: 'p', memory, memoryLimit: '1000Mi' })] }} /></MemoryRouter>)
      const fill = screen.getByRole('progressbar', { name: 'p memory' }).firstElementChild as HTMLElement
      const cls = fill.className
      unmount()
      return cls
    }
    expect(fillFor('950Mi')).toContain('bg-red-500')
    expect(fillFor('900Mi')).toContain('bg-red-500')
    expect(fillFor('899Mi')).toContain('bg-yellow-500')
    expect(fillFor('800Mi')).toContain('bg-yellow-500')
    expect(fillFor('700Mi')).toContain('bg-yellow-500')
    expect(fillFor('699Mi')).toContain('bg-green-500')
    expect(fillFor('500Mi')).toContain('bg-green-500')
  })

  it('shows a dash instead of a bar when usage or the limit is unknown', () => {
    render(<MemoryRouter><PodsPanel knight={{ ...base, pods: [pod({ name: 'x' })] }} /></MemoryRouter>)
    expect(screen.queryByRole('progressbar', { name: 'x CPU' })).toBeNull()
    expect(screen.queryByRole('progressbar', { name: 'x memory' })).toBeNull()
  })

  it('does not show the metrics note when any pod reports usage, only when every pod lacks it', () => {
    const { unmount } = render(<MemoryRouter><PodsPanel knight={{ ...base, pods: [pod({ cpu: '100m' })] }} /></MemoryRouter>)
    expect(screen.queryByText(/metrics-server/)).toBeNull()
    unmount()
    const memOnly = render(<MemoryRouter><PodsPanel knight={{ ...base, pods: [pod({ memory: '10Mi' })] }} /></MemoryRouter>)
    expect(screen.queryByText(/metrics-server/)).toBeNull()
    memOnly.unmount()
    render(<MemoryRouter><PodsPanel knight={{ ...base, pods: [pod({ name: 'a', cpu: '100m' }), pod({ name: 'b' })] }} /></MemoryRouter>)
    expect(screen.queryByText(/metrics-server/)).toBeNull()
  })
})

describe('ReplicaDots / KnightCard', () => {
  it('renders ready, starting and draining dots with current/max', () => {
    const k: Knight = { ...base, scaling, pods: [pod({ name: 'a' }), pod({ name: 'b', ready: false }), pod({ name: 'c', draining: true })] }
    const { container } = render(<ReplicaDots knight={k} />)
    expect(container.querySelector('[data-state="ready"]')).not.toBeNull()
    expect(container.querySelector('[data-state="starting"]')).not.toBeNull()
    expect(container.querySelector('[data-state="draining"]')).not.toBeNull()
    expect(screen.getByText('3/5')).toBeInTheDocument()
    expect(screen.getByText('1 ready, 1 starting, 1 draining, max 5')).toBeInTheDocument()
    expect(container.querySelector('[data-state="starting"]')).toHaveTextContent('starting')
  })

  it('card shows scaled to zero, not offline', () => {
    const k: Knight = { ...base, status: 'scaled-to-zero', ready: false, pods: [], scaling: { ...scaling, currentReplicas: 0, readyReplicas: 0, desiredReplicas: 0 } }
    render(<KnightCard knight={k} />)
    expect(screen.getAllByText(/scaled to zero/i).length).toBeGreaterThan(0)
    expect(screen.queryByText('offline')).toBeNull()
  })
})
