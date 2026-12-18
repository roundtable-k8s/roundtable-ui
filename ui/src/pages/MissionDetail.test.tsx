import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { MissionDetailPage } from './MissionDetail'
import { ApiError } from '../lib/api'
import { formatDateTime } from '../lib/format'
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

const regionOrder = () => screen.getAllByRole('region').map(r => r.getAttribute('aria-label'))
const budgetValue = (cost: HTMLElement) => within(cost).getByText('Budget').nextElementSibling as HTMLElement
const config = { traceUrlTemplate: 'https://traces.example/{traceId}' }
// The mission for any URL, and for the results URL a finished mission fetches an empty result.
function withResults(over: Partial<Mission>) {
  return (url: string) => Promise.resolve(url.endsWith('/results') ? { phase: over.phase, chains: {} } : mission(over))
}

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

  it('shows each timing, with a dash for a stage that has not happened', async () => {
    mockApiGet.mockResolvedValue(mission())
    renderPage()
    const timing = await screen.findByRole('region', { name: 'timing' })
    const value = (label: string) => within(timing).getByText(label).nextElementSibling
    expect(value('Started')).toHaveTextContent(formatDateTime('2026-11-25T06:00:00Z'))
    expect(value('Created')).toHaveTextContent(/^—$/)
    expect(value('Completed')).toHaveTextContent(/^—$/)
    expect(value('Expires')).toHaveTextContent(/^—$/)
  })

  it('looks up the fleet only when a mission knight is not ready', async () => {
    mockApiGet.mockResolvedValue(mission())
    renderPage()
    await screen.findByText('Ship the thing')
    expect(mockApiGet).not.toHaveBeenCalledWith('/api/fleet', expect.anything())
  })

  it('shows a condition that is not True even without a plain explanation', async () => {
    mockApiGet.mockResolvedValue(mission({
      conditions: [{ type: 'Ready', status: 'False', reason: 'Waiting', message: 'still waiting for the operator' }],
    }))
    renderPage()
    const why = await screen.findByRole('region', { name: 'why' })
    expect(why).toHaveTextContent('Ready')
    expect(why).toHaveTextContent('Waiting')
    expect(why).toHaveTextContent('still waiting for the operator')
  })

  it('leaves out the empty parts of a condition with no sentence, reason or message', async () => {
    mockApiGet.mockResolvedValue(mission({ conditions: [{ type: 'Ready', status: 'False' }] }))
    renderPage()
    const why = await screen.findByRole('region', { name: 'why' })
    expect(why).toHaveTextContent('Ready')
    expect(why).not.toHaveTextContent('·')
    expect(Array.from(why.querySelectorAll('p')).every(p => p.textContent !== '')).toBe(true)
  })

  it('does not show a planning result while the mission is still planning', async () => {
    mockApiGet.mockResolvedValue(mission({ phase: 'Planning', planningResult: { chainsGenerated: 2, knightsGenerated: 1 } as never }))
    renderPage()
    await screen.findByText('Ship the thing')
    expect(screen.queryByRole('region', { name: 'planning result' })).not.toBeInTheDocument()
  })

  it('lists the knights on the mission when there are no knight statuses yet', async () => {
    mockApiGet.mockResolvedValue(mission({ knightStatuses: [], knights: ['galahad'] }))
    renderPage()
    const knights = await screen.findByRole('region', { name: 'knights' })
    expect(within(knights).getByRole('listitem')).toHaveTextContent('galahad')
    expect(knights).not.toHaveTextContent('No knights assigned yet.')
  })

  it('lists the chains on the mission when there are no chain statuses yet', async () => {
    mockApiGet.mockResolvedValue(mission({ chainStatuses: [], chains: ['c1', 'c2'] }))
    renderPage()
    const chains = await screen.findByRole('region', { name: 'chains' })
    expect(within(chains).getAllByRole('listitem').map(li => li.textContent)).toEqual(['c1', 'c2'])
  })

  it('shows the spend against the budget in dollars', async () => {
    mockApiGet.mockResolvedValue(mission({ costBudgetUSD: '5', totalCost: '1.5' }))
    renderPage()
    const cost = await screen.findByRole('region', { name: 'cost' })
    expect(budgetValue(cost)).toHaveTextContent(/^\$1\.50 \/ \$5\.00$/)
  })

  it('says "none" for the budget when the mission has no limit', async () => {
    mockApiGet.mockResolvedValue(mission({ costBudgetUSD: '', totalCost: '1.5' }))
    renderPage()
    const cost = await screen.findByRole('region', { name: 'cost' })
    expect(budgetValue(cost)).toHaveTextContent(/^none$/)
  })

  it('omits the cost-per-knight list when there is no breakdown', async () => {
    mockApiGet.mockResolvedValue(mission())
    renderPage()
    await screen.findByText('Ship the thing')
    expect(screen.queryByRole('list', { name: 'cost per knight' })).not.toBeInTheDocument()
  })

  it('shows success criteria and briefing only when the mission sets them', async () => {
    mockApiGet.mockResolvedValue(mission())
    renderPage()
    await screen.findByText('Ship the thing')
    expect(screen.queryByRole('region', { name: 'success criteria' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'briefing' })).not.toBeInTheDocument()
  })

  it('shows success criteria and briefing when the mission sets them', async () => {
    mockApiGet.mockResolvedValue(mission({ successCriteria: 'All tests pass', briefing: 'Start with the API' }))
    renderPage()
    expect(await screen.findByRole('region', { name: 'success criteria' })).toHaveTextContent('All tests pass')
    expect(screen.getByRole('region', { name: 'briefing' })).toHaveTextContent('Start with the API')
  })

  it('links to the trace when the mission has a trace ID', async () => {
    const traceId = 'a'.repeat(32)
    mockApiGet.mockImplementation((url: string) => Promise.resolve(url === '/api/config' ? config : mission({ traceId })))
    renderPage()
    expect(await screen.findByRole('link', { name: /View trace/ })).toHaveAttribute('href', `https://traces.example/${traceId}`)
  })

  it('renders no empty wrapper when the mission has no trace ID', async () => {
    mockApiGet.mockImplementation((url: string) => Promise.resolve(url === '/api/config' ? config : mission()))
    renderPage()
    await screen.findByText('Ship the thing')
    expect(screen.queryByRole('link', { name: /View trace/ })).not.toBeInTheDocument()
    expect(document.querySelector('div.text-sm:empty')).toBeNull()
  })

  it('shows no results section for a running mission without a result', async () => {
    mockApiGet.mockResolvedValue(mission())
    const { container } = renderPage()
    await screen.findByText('Ship the thing')
    expect(screen.queryByRole('region', { name: 'results' })).not.toBeInTheDocument()
    expect(container.querySelector('pre')).toBeNull()
  })

  it.each(['Failed', 'Expired'])('puts the results of a %s mission above timing', async (phase) => {
    mockApiGet.mockImplementation(withResults({ phase }))
    renderPage()
    await screen.findByRole('region', { name: 'results' })
    expect(regionOrder().indexOf('results')).toBeLessThan(regionOrder().indexOf('timing'))
  })

  it('treats a CleaningUp mission as finished once it has completed', async () => {
    mockApiGet.mockImplementation(withResults({ phase: 'CleaningUp', completedAt: '2026-11-25T07:00:00Z', result: 'done' }))
    renderPage()
    await screen.findByRole('region', { name: 'results' })
    expect(regionOrder().indexOf('results')).toBeLessThan(regionOrder().indexOf('timing'))
  })

  it('keeps a CleaningUp mission that has not completed below the other sections', async () => {
    mockApiGet.mockImplementation(withResults({ phase: 'CleaningUp', result: 'almost' }))
    renderPage()
    await screen.findByRole('region', { name: 'results' })
    expect(regionOrder().indexOf('results')).toBeGreaterThan(regionOrder().indexOf('timing'))
  })

  it('does not treat an active mission with a completion time as finished', async () => {
    mockApiGet.mockResolvedValue(mission({ phase: 'Active', completedAt: '2026-11-25T07:00:00Z', result: 'halfway' }))
    renderPage()
    await screen.findByText('halfway')
    expect(regionOrder().indexOf('results')).toBeGreaterThan(regionOrder().indexOf('timing'))
  })

  it('shows no truncation note when the result is not cut', async () => {
    mockApiGet.mockResolvedValue(mission({ result: 'abc', resultTruncated: false, resultLength: 3 }))
    renderPage()
    expect(await screen.findByText('abc')).toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('shows no truncation note when the full length is unknown', async () => {
    mockApiGet.mockResolvedValue(mission({ result: 'abc', resultTruncated: true, resultLength: null }))
    renderPage()
    expect(await screen.findByText('abc')).toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('shows no truncation note and does not fail without a result', async () => {
    mockApiGet.mockResolvedValue(mission({ resultTruncated: true, resultLength: 10 }))
    renderPage()
    await screen.findByText('Ship the thing')
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('names the missing mission in the not-found message', async () => {
    mockApiGet.mockRejectedValue(new ApiError(404, 'mission not found'))
    renderPage()
    expect(await screen.findByText('No mission named m1.')).toBeInTheDocument()
  })

  it('fetches the mission by its route name, never a placeholder', async () => {
    mockApiGet.mockResolvedValue(mission())
    render(<MemoryRouter><MissionDetailPage /></MemoryRouter>)
    await waitFor(() => expect(mockApiGet).toHaveBeenCalled())
    expect(mockApiGet.mock.calls.map(c => String(c[0])).join(' ')).not.toContain('Stryker')
  })

  it('shows only the knight the fleet reports as scaled to zero as Asleep', async () => {
    mockApiGet.mockImplementation((url: string) => Promise.resolve(url === '/api/fleet'
      ? [{ name: 'kay', status: 'scaled-to-zero', ready: false }]
      : mission({ knightStatuses: [
        { name: 'patsy', ready: false, tasksCompleted: 0, ephemeral: false },
        { name: 'kay', ready: false, tasksCompleted: 0, ephemeral: false },
      ] })))
    renderPage()
    const knights = await screen.findByRole('region', { name: 'knights' })
    await waitFor(() => expect(within(knights).getByText('Asleep')).toBeInTheDocument())
    const row = (name: string) => within(knights).getByText(name).closest('.rounded-lg')
    expect(row('kay')).toHaveTextContent('Asleep')
    expect(row('patsy')).toHaveTextContent('Not Ready')
  })

  it('shows the spinner while the first load is in flight', () => {
    mockApiGet.mockReturnValue(new Promise(() => {}))
    renderPage()
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()
  })

  it('hides the spinner once the mission has loaded', async () => {
    mockApiGet.mockResolvedValue(mission())
    renderPage()
    await screen.findByText('Ship the thing')
    expect(screen.queryByRole('status', { name: 'Loading' })).not.toBeInTheDocument()
  })

  it('hides the spinner when the load failed', async () => {
    mockApiGet.mockRejectedValue(new ApiError(500, 'boom'))
    renderPage()
    expect(await screen.findByText(/Failed to load mission: boom/)).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading' })).not.toBeInTheDocument()
  })

  it('hides the spinner when the mission was not found', async () => {
    mockApiGet.mockRejectedValue(new ApiError(404, 'mission not found'))
    renderPage()
    expect(await screen.findByText('Mission not found')).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading' })).not.toBeInTheDocument()
  })
})
