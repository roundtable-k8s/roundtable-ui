import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { MissionDetailPage } from './MissionDetail'
import { ApiError } from '../lib/api'
import type { Mission } from '../hooks/useMissions'

const mockApiGet = vi.fn()
const mockApiDelete = vi.fn()
vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiDelete: (...a: unknown[]) => mockApiDelete(...a),
}))

function mission(over: Partial<Mission> = {}): Mission {
  return {
    table: 'fleet-a', name: 'm1', namespace: 'roundtable', phase: 'Active', objective: 'Ship the thing',
    startedAt: '2026-11-25T06:00:00Z', expiresAt: null, knights: ['galahad'], chains: ['c1'],
    costBudgetUSD: '5', totalCost: '1.5', ttlSeconds: 3600, timeoutSeconds: 600, roundTableRef: 'rt',
    knightStatuses: [{ name: 'galahad', ready: true, tasksCompleted: 2, ephemeral: false }],
    chainStatuses: [{ name: 'build', chainCRName: 'm1-build', phase: 'Running', costUSD: '1.5' }],
    ...over,
  }
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/missions/m1']}>
      <Routes>
        <Route path="/missions/:name" element={<MissionDetailPage />} />
        <Route path="/missions" element={<div>missions list</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => { mockApiGet.mockReset(); mockApiDelete.mockReset() })

describe('MissionDetailPage', () => {
  it('renders status, objective, knights, chains and cost', async () => {
    mockApiGet.mockResolvedValue(mission())
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: /m1/ })).toBeInTheDocument()
    expect(screen.getByText('Ship the thing')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(mockApiGet).toHaveBeenCalledWith('/api/missions/m1', expect.anything())
    expect(within(screen.getByRole('region', { name: 'knights' })).getByText('galahad')).toBeInTheDocument()
    const chain = within(screen.getByRole('region', { name: 'chains' })).getByRole('link', { name: 'build' })
    expect(chain).toHaveAttribute('href', '/chains?chain=m1-build')
    expect(screen.getByRole('region', { name: 'cost' })).toHaveTextContent('/')
    expect(screen.queryByRole('region', { name: 'why' })).not.toBeInTheDocument()
  })

  it('shows "Mission not found" with a link back on 404, without an error banner', async () => {
    mockApiGet.mockRejectedValue(new ApiError(404, 'mission not found'))
    renderPage()
    expect(await screen.findByText('Mission not found')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to missions' })).toHaveAttribute('href', '/missions')
    expect(screen.queryByText(/Failed to load mission/)).not.toBeInTheDocument()
  })

  it('shows an error banner on other errors', async () => {
    mockApiGet.mockRejectedValue(new ApiError(500, 'boom'))
    renderPage()
    expect(await screen.findByText(/Failed to load mission: boom/)).toBeInTheDocument()
    expect(screen.queryByText('Mission not found')).not.toBeInTheDocument()
  })

  it('handles null knights and chains', async () => {
    mockApiGet.mockResolvedValue(mission({ knights: null, chains: null, knightStatuses: undefined, chainStatuses: undefined }))
    renderPage()
    expect(await screen.findByText('No knights assigned yet.')).toBeInTheDocument()
    expect(screen.getByText('No chains yet.')).toBeInTheDocument()
  })

  it('lists only conditions that are not True under Why', async () => {
    mockApiGet.mockResolvedValue(mission({
      conditions: [
        { type: 'Ready', status: 'True', reason: 'AllGood' },
        { type: 'BudgetOK', status: 'False', reason: 'OverBudget', message: 'spent more than allowed' },
      ],
    }))
    renderPage()
    const why = await screen.findByRole('region', { name: 'why' })
    expect(why).toHaveTextContent('BudgetOK')
    expect(why).toHaveTextContent('OverBudget')
    expect(why).toHaveTextContent('spent more than allowed')
    expect(why).not.toHaveTextContent('AllGood')
  })

  it('lists the cost per knight from costBreakdown', async () => {
    mockApiGet.mockResolvedValue(mission({
      costBreakdown: [
        { name: 'galahad', costUSD: '0.9', ephemeral: false },
        { name: 'tmp-1', costUSD: '0.6', ephemeral: true },
      ],
    }))
    renderPage()
    const list = await screen.findByRole('list', { name: 'cost per knight' })
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('galahad')
    expect(items[0]).toHaveTextContent('0.9')
    expect(items[1]).toHaveTextContent('tmp-1')
  })

  it('deletes the mission after confirmation and returns to the list', async () => {
    mockApiGet.mockResolvedValue(mission())
    mockApiDelete.mockResolvedValue(undefined)
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('missions list')).toBeInTheDocument()
    expect(mockApiDelete).toHaveBeenCalledTimes(1)
    expect(mockApiDelete.mock.calls[0][0]).toBe('/api/missions/m1')
  })

  it('shows the planning result for a meta-mission after planning', async () => {
    mockApiGet.mockResolvedValue(mission({ metaMission: true, planningResult: { chainsGenerated: 2, knightsGenerated: 1 } as never }))
    renderPage()
    const region = await screen.findByRole('region', { name: 'planning result' })
    expect(within(region).getByText('Planning Complete')).toBeInTheDocument()
  })

  it('omits the planning result section without one', async () => {
    mockApiGet.mockResolvedValue(mission())
    renderPage()
    await screen.findByText('Ship the thing')
    expect(screen.queryByRole('region', { name: 'planning result' })).not.toBeInTheDocument()
  })

  it('says how much of the result is shown when the API cut it', async () => {
    mockApiGet.mockResolvedValue(mission({ result: 'x'.repeat(4000), resultTruncated: true, resultLength: 5200 }))
    renderPage()
    expect(await screen.findByRole('note')).toHaveTextContent('showing 4000 of 5200 characters')
  })

  it('shows no truncation note for a short result', async () => {
    mockApiGet.mockResolvedValue(mission({ result: 'all done' }))
    renderPage()
    expect(await screen.findByText('all done')).toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('puts a finished mission\'s answer above timing and planning, as Markdown', async () => {
    mockApiGet.mockImplementation((url: string) => url.endsWith('/results')
      ? Promise.resolve({ phase: 'CleaningUp', chains: { build: { output: 'The **answer**', steps: [{ name: 'ask', output: 'The **answer**' }] } } })
      : Promise.resolve(mission({ phase: 'Succeeded', completedAt: '2026-11-25T07:00:00Z', planningResult: { chainsGenerated: 1, knightsGenerated: 1 } as never })))
    renderPage()
    expect(await screen.findByText('answer')).toBeInTheDocument()
    expect(screen.getAllByText('answer')).toHaveLength(1)
    const order = screen.getAllByRole('region').map(r => r.getAttribute('aria-label'))
    expect(order.indexOf('results')).toBeLessThan(order.indexOf('timing'))
    expect(order.indexOf('results')).toBeLessThan(order.indexOf('planning result'))
    expect(screen.getByText('Succeeded')).toBeInTheDocument()
    expect(screen.queryByText(/CleaningUp/)).not.toBeInTheDocument()
  })

  it('keeps a running mission\'s partial result below the other sections', async () => {
    mockApiGet.mockResolvedValue(mission({ result: 'halfway' }))
    renderPage()
    await screen.findByText('halfway')
    const order = screen.getAllByRole('region').map(r => r.getAttribute('aria-label'))
    expect(order.indexOf('results')).toBeGreaterThan(order.indexOf('cost'))
    expect(mockApiGet).not.toHaveBeenCalledWith(expect.stringContaining('/results'), expect.anything())
  })

  it('explains an assembly timeout in plain words, naming the knight, and keeps the reason (#851)', async () => {
    mockApiGet.mockImplementation((url: string) => Promise.resolve(url === '/api/fleet' ? [] : mission({
      phase: 'Failed',
      knightStatuses: [{ name: 'patsy', ready: false, tasksCompleted: 0, ephemeral: false }],
      conditions: [{ type: 'KnightsReady', status: 'False', reason: 'AssemblyTimeout', message: 'Knights not ready within 5m0s: [patsy]' }],
    })))
    renderPage()
    const why = await screen.findByRole('region', { name: 'why' })
    expect(why).toHaveTextContent('The mission gave up because knight patsy was not ready in time.')
    expect(why).toHaveTextContent('AssemblyTimeout')
    expect(why).toHaveTextContent('Knights not ready within 5m0s: [patsy]')
  })

  it('shows a failure the operator records as Complete=True with its plain sentence (#851)', async () => {
    mockApiGet.mockResolvedValue(mission({
      phase: 'Failed',
      conditions: [
        { type: 'Complete', status: 'True', reason: 'Timeout', message: 'Mission timeout exceeded' },
        { type: 'Admitted', status: 'True', reason: 'Admitted' },
      ],
    }))
    renderPage()
    const why = await screen.findByRole('region', { name: 'why' })
    expect(why).toHaveTextContent('The mission ran longer than its time limit and was stopped.')
    expect(why).toHaveTextContent('Mission timeout exceeded')
    expect(why).not.toHaveTextContent('Admitted')
  })

  it('shows a knight scaled to zero as Asleep, not Not Ready (#851)', async () => {
    mockApiGet.mockImplementation((url: string) => Promise.resolve(url === '/api/fleet'
      ? [{ name: 'patsy', status: 'scaled-to-zero', ready: false }, { name: 'kay', status: 'offline', ready: false }]
      : mission({ knightStatuses: [
        { name: 'patsy', ready: false, tasksCompleted: 0, ephemeral: false },
        { name: 'kay', ready: false, tasksCompleted: 0, ephemeral: false },
      ] })))
    renderPage()
    const knights = await screen.findByRole('region', { name: 'knights' })
    expect(await within(knights).findByText('Asleep')).toBeInTheDocument()
    expect(within(knights).getAllByText('Not Ready')).toHaveLength(1)
    expect(mockApiGet).toHaveBeenCalledWith('/api/fleet', expect.anything())
  })

  it('says "no cost yet" in both the total and the budget line without cost data (#851)', async () => {
    mockApiGet.mockResolvedValue(mission({ totalCost: '', costBudgetUSD: '5' }))
    renderPage()
    const cost = await screen.findByRole('region', { name: 'cost' })
    expect(within(cost).getAllByText(/no cost yet/)).toHaveLength(2)
    expect(cost).toHaveTextContent('no cost yet / $5.00')
    expect(cost).not.toHaveTextContent('$0.0000')
  })
})
