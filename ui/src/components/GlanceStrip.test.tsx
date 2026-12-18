import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { GlanceChips, GlanceStrip } from './GlanceStrip'
import { apiGet } from '../lib/api'

vi.mock('../lib/api', () => ({ apiGet: vi.fn() }))

type Fix = { health?: unknown; dead?: unknown; schedules?: unknown; queues?: unknown; fail?: string }
function mockApi(f: Fix) {
  vi.mocked(apiGet).mockImplementation((url: string) => {
    const key = url.startsWith('/api/health') ? 'health' : url.startsWith('/api/dead') || url.includes('dead') ? 'dead' : url.startsWith('/api/schedules') ? 'schedules' : 'queues'
    if (f.fail === key) return Promise.reject(new Error('boom'))
    return Promise.resolve((f as Record<string, unknown>)[key] as never)
  })
}
const healthy: Fix = {
  health: { kubernetes: 'ok', nats: 'connected' },
  dead: { deadLetters: [] },
  schedules: { schedules: [] },
  queues: [],
}
const renderStrip = (knights: { status: string }[] | null = [{ status: 'online' }]) =>
  render(<MemoryRouter><GlanceStrip knights={knights as never} /></MemoryRouter>)

beforeEach(() => { vi.mocked(apiGet).mockReset() })

describe('GlanceStrip', () => {
  it('shows a single All clear when healthy', async () => {
    mockApi(healthy)
    renderStrip()
    expect(await screen.findByText('All clear')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })
  it('warns when NATS is reconnecting', async () => {
    mockApi({ ...healthy, health: { kubernetes: 'ok', nats: 'reconnecting' } })
    renderStrip()
    expect(await screen.findByText('NATS reconnecting')).toHaveAttribute('data-tone', 'warn')
  })
  it('links open failed tasks to /failed', async () => {
    mockApi({ ...healthy, dead: { deadLetters: [{ table: '' }, { table: '' }] } })
    renderStrip()
    expect(await screen.findByRole('link', { name: '2 open failed tasks' })).toHaveAttribute('href', '/failed')
  })
  it('reports offline knights, failing schedules and backed-up queues', async () => {
    mockApi({
      ...healthy,
      schedules: { schedules: [{ lastResult: { time: 't', outcome: 'failed' } }] },
      queues: [{ consumerFound: true, oldestWaitSeconds: 900, pending: 1, freeSlots: 0 }],
    })
    renderStrip([{ status: 'offline' }])
    expect(await screen.findByRole('link', { name: '1 knight not ready' })).toHaveAttribute('href', '/fleet?status=offline')
    expect(await screen.findByRole('link', { name: '1 schedule failing' })).toHaveAttribute('href', '/schedules')
    expect(await screen.findByRole('link', { name: '1 queue backed up' })).toHaveAttribute('href', '/fleet?tab=queues')
  })
  it('shows a failing source as unknown, not ok', async () => {
    mockApi({ ...healthy, fail: 'queues' })
    renderStrip()
    expect(await screen.findByText('Queues unknown')).toHaveAttribute('data-tone', 'unknown')
    expect(screen.queryByText('All clear')).toBeNull()
  })
  it('shows the API chip as unknown when /api/health fails', async () => {
    mockApi({ ...healthy, fail: 'health' })
    renderStrip()
    expect(await screen.findByText('API status unknown')).toHaveAttribute('data-tone', 'unknown')
    expect(screen.queryByText('All clear')).toBeNull()
  })
  it('shows unknown knights when the fleet failed to load', async () => {
    mockApi(healthy)
    renderStrip(null)
    expect(await screen.findByText('Knights unknown')).toBeInTheDocument()
  })

  it('polls the queues endpoint', async () => {
    mockApi(healthy)
    renderStrip()
    expect(await screen.findByText('All clear')).toBeInTheDocument()
    expect(vi.mocked(apiGet).mock.calls.map((c) => String(c[0]))).toContain('/api/queues')
  })
  it('colours each tone with its own text, border and background', () => {
    const tones = ['ok', 'warn', 'bad', 'unknown'] as const
    render(<MemoryRouter><GlanceChips items={tones.map((tone) => ({ id: tone, label: tone, tone, to: '/' }))} /></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'ok' })).toHaveClass('border-green-500/30', 'bg-green-500/10', 'text-green-300')
    expect(screen.getByRole('link', { name: 'warn' })).toHaveClass('border-yellow-500/30', 'bg-yellow-500/10', 'text-yellow-300')
    expect(screen.getByRole('link', { name: 'bad' })).toHaveClass('border-red-500/30', 'bg-red-500/10', 'text-red-300')
    expect(screen.getByRole('link', { name: 'unknown' })).toHaveClass('border-gray-500/30', 'bg-gray-500/10', 'text-gray-300')
  })

  it('GlanceChips renders given items as tone-marked links without fetching', () => {
    render(<MemoryRouter><GlanceChips items={[{ id: 'queues', label: '2 queues backed up', tone: 'warn', to: '/fleet?tab=queues' }]} /></MemoryRouter>)
    const link = screen.getByRole('link', { name: '2 queues backed up' })
    expect(link).toHaveAttribute('href', '/fleet?tab=queues')
    expect(link).toHaveAttribute('data-tone', 'warn')
    expect(apiGet).not.toHaveBeenCalled()
  })
})
