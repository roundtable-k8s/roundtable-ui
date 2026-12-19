import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { RunningPage } from './Running'
import type { RunningTask } from '../lib/running'
import type { RunningState } from '../hooks/useRunning'

const iso = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000).toISOString()

const tasks: RunningTask[] = [
  {
    taskId: 'task-run-1', knight: 'galahad', pod: 'galahad-abc', slot: 1, concurrency: 2,
    runId: 'run-1', chainName: 'pr-pipeline', stepName: 'implement', model: 'opus',
    status: 'running', startedAt: iso(125), lastHeartbeat: iso(5), costUsd: 0.42,
    lastTool: { tool: 'Bash', argsSummary: 'npm test' },
  },
  {
    taskId: 'task-stale-1', knight: 'lancelot', pod: 'lancelot-xyz', slot: 0,
    status: 'stale', startedAt: iso(600), lastHeartbeat: iso(200),
  },
  {
    taskId: 'task-lost-1', knight: 'galahad', pod: 'galahad-dead', slot: 0,
    status: 'lost', reason: 'pod_gone', startedAt: iso(900), lastHeartbeat: iso(400),
  },
]

let state: RunningState
let connected = true
const refresh = vi.fn()
vi.mock('../hooks/useRunning', () => ({ useRunning: () => state }))
const send = vi.fn(() => true)
vi.mock('../hooks/useWebSocket', () => ({
  useWebSocket: () => ({ connected, events: [], send, subscribeTopic: () => () => {} }),
}))

function renderPage(url = '/running') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <RunningPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  connected = true
  refresh.mockClear()
  state = { tasks: new Map(tasks.map((t) => [t.taskId, t])), loading: false, error: null, unavailable: false, refresh }
})

describe('RunningPage', () => {
  it('lists every in-flight task with its columns', () => {
    renderPage()
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows).toHaveLength(3)
    // oldest first
    expect(rows.map((r) => r.getAttribute('data-status'))).toEqual(['lost', 'stale', 'running'])
    const running = within(rows[2])
    expect(running.getByText('galahad-abc')).toBeInTheDocument()
    expect(running.getByText('opus')).toBeInTheDocument()
    expect(running.getByText('Bash')).toBeInTheDocument()
    expect(running.getByText('$0.42')).toBeInTheDocument()
    expect(running.getByText('2m 5s')).toBeInTheDocument()
    expect(running.getByRole('link')).toHaveAttribute('href', '/chains?chain=pr-pipeline')
  })

  it('names the table, scopes headers and hints at Enter on rows', () => {
    renderPage()
    const table = screen.getByRole('table', { name: /running tasks/i })
    expect(table).toHaveAccessibleDescription('Press Enter on a row to open its details')
    for (const th of screen.getAllByRole('columnheader')) expect(th).toHaveAttribute('scope', 'col')
  })

  it('filters by knight, status and chain', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.selectOptions(screen.getByLabelText('Filter by knight'), 'galahad')
    expect(screen.getAllByRole('row')).toHaveLength(3)
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'lost')
    expect(screen.getAllByRole('row')).toHaveLength(2)
    await user.selectOptions(screen.getByLabelText('Filter by status'), '')
    await user.selectOptions(screen.getByLabelText('Filter by chain'), 'pr-pipeline')
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveAttribute('data-status', 'running')
  })

  it('applies filters from the URL', () => {
    renderPage('/live?status=stale')
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(within(rows[0]).getByText('lancelot')).toBeInTheDocument()
  })

  it('opens the task activity panel on row click', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByText('lancelot-xyz'))
    const dialog = screen.getByRole('dialog', { name: 'Task activity task-stale-1' })
    expect(within(dialog).getByText('lancelot-xyz')).toBeInTheDocument()
    expect(send).toHaveBeenCalledWith({ subscribe: 'activity', taskId: 'task-stale-1' })
    await user.click(within(dialog).getByLabelText('Close'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(send).toHaveBeenCalledWith({ unsubscribe: 'activity', taskId: 'task-stale-1' })
  })

  it('keeps the panel open after the task leaves the running list', () => {
    const { rerender } = renderPage('/live?task=task-run-1')
    expect(screen.getByRole('dialog', { name: 'Task activity task-run-1' })).toBeInTheDocument()
    state = { ...state, tasks: new Map() }
    rerender(
      <MemoryRouter initialEntries={['/live?task=task-run-1']}>
        <RunningPage />
      </MemoryRouter>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Task activity task-run-1' })
    // header falls back to the last registry entry
    expect(within(dialog).getByText('galahad-abc')).toBeInTheDocument()
  })

  it('shows the lost reason in the panel', () => {
    renderPage('/live?task=task-lost-1')
    expect(screen.getByText('Pod gone')).toBeInTheDocument()
  })

  it('shows counts and an empty state', () => {
    state = { ...state, tasks: new Map() }
    renderPage()
    expect(screen.getByText('Nothing is running right now.')).toBeInTheDocument()
  })

  it('explains when the backend has no running endpoint', () => {
    state = { ...state, tasks: new Map(), unavailable: true }
    renderPage()
    expect(screen.getByText(/does not report running tasks/)).toBeInTheDocument()
  })

  it('offers Retry after a failed load', async () => {
    state = { ...state, tasks: new Map(), error: 'boom' }
    renderPage()
    await userEvent.click(screen.getByRole('button', { name: /retry/i }))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('has a Refresh button that reloads the list', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('button', { name: /refresh/i }))
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})

describe('RunningPage table filter', () => {
  it('shows only the tasks of the table selected in the URL', () => {
    state = {
      ...state,
      tasks: new Map([
        { ...tasks[0], table: 'alpha' },
        { ...tasks[1], table: 'beta' },
        { ...tasks[2] },
      ].map((t) => [t.taskId, t])),
    }
    renderPage('/running?table=alpha')
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('galahad-abc')
    expect(screen.queryByText('lancelot-xyz')).toBeNull()
  })

  it('shows every table without a selection', () => {
    state = { ...state, tasks: new Map([{ ...tasks[0], table: 'alpha' }, { ...tasks[1], table: 'beta' }].map((t) => [t.taskId, t])) }
    renderPage('/running')
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(2)
  })
})

const full: RunningTask = {
  taskId: 'task-aaaaaaaaaaaa-long', knight: 'bors', pod: 'bors-1', node: 'node-7', slot: 1, concurrency: 4,
  runId: 'run-bbbbbbbbbbbb-long', chainName: 'deploy', stepName: 'ship', model: 'sonnet',
  status: 'stale', reason: 'max_deliveries', startedAt: iso(60), lastHeartbeat: iso(30),
  turns: 7, inputTokens: 1200, outputTokens: 34, costUsd: 0.5, currentTool: 'Edit',
}
const bare: RunningTask = { taskId: 'task-bare', knight: 'kay', status: 'running', startedAt: iso(10) }

function setTasks(...list: RunningTask[]) {
  state = { ...state, tasks: new Map(list.map((t) => [t.taskId, t])) }
}

describe('RunningPage cells', () => {
  it('shows the column headers', () => {
    renderPage()
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Status', 'Knight', 'Pod', 'Slot', 'Task', 'Run', 'Chain / step', 'Model', 'Elapsed', 'Heartbeat', 'Last tool', 'Cost',
    ])
  })

  it('shows the status badge, truncated ids, slot and chain step of a full row', () => {
    setTasks(full)
    renderPage()
    const row = within(screen.getAllByRole('row')[1])
    expect(row.getByText('stale')).toBeInTheDocument()
    expect(row.getByText('bors-1')).toBeInTheDocument()
    expect(row.getByText('1')).toBeInTheDocument()
    expect(row.getByText('task-aaaaaaa')).toBeInTheDocument()
    expect(row.getByText('run-bbbbbbbb')).toBeInTheDocument()
    expect(row.getByText('sonnet')).toBeInTheDocument()
    expect(row.getByText('Edit')).toBeInTheDocument()
    expect(row.getByRole('link')).toHaveTextContent('deploy / ship')
    expect(row.getByText('$0.50')).toBeInTheDocument()
  })

  it('shows a dash for every missing value', () => {
    setTasks(bare)
    renderPage()
    const cells = within(screen.getAllByRole('row')[1]).getAllByRole('cell')
    // pod, slot, run, chain, model, last tool, cost
    expect(cells.map((c) => c.textContent)).toEqual(['running', 'kay', '—', '—', 'task-bare', '—', '—', '—', expect.stringMatching(/^\d+s$/), '—', '—', '—'])
  })

  it('shows the chain name alone when there is no step, and keeps the row closed on link click', async () => {
    setTasks({ ...bare, chainName: 'solo' })
    renderPage()
    const link = screen.getByRole('link')
    expect(link).toHaveTextContent(/^solo$/)
    await userEvent.click(link)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('right-aligns the cost column', () => {
    renderPage()
    expect(screen.getByRole('columnheader', { name: 'Cost' })).toHaveClass('text-right')
  })

  it('shows the last tool when no tool is current, and a zero slot and cost', () => {
    setTasks({ ...bare, slot: 0, costUsd: 0, lastTool: { tool: 'Grep' } })
    renderPage()
    const cells = within(screen.getAllByRole('row')[1]).getAllByRole('cell')
    expect(cells[3]).toHaveTextContent('0')
    expect(cells[10]).toHaveTextContent('Grep')
    expect(cells[11]).toHaveTextContent('$0.0000')
  })
})

describe('RunningPage keyboard', () => {
  it.each(['Enter', ' '])('opens the panel with %j and prevents the default', (key) => {
    renderPage()
    const row = screen.getByText('lancelot-xyz').closest('tr')!
    expect(fireEvent.keyDown(row, { key })).toBe(false)
    expect(screen.getByRole('dialog', { name: 'Task activity task-stale-1' })).toBeInTheDocument()
  })

  it('ignores other keys', () => {
    renderPage()
    const row = screen.getByText('lancelot-xyz').closest('tr')!
    expect(fireEvent.keyDown(row, { key: 'a' })).toBe(true)
    expect(fireEvent.keyDown(row, { key: 'Tab' })).toBe(true)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('RunningPage header and stats', () => {
  it('shows the live connection state', () => {
    renderPage()
    expect(screen.getByText(/🟢 Live/)).toBeInTheDocument()
    expect(screen.queryByText(/Disconnected/)).not.toBeInTheDocument()
  })

  it('shows a disconnected socket', () => {
    connected = false
    renderPage()
    expect(screen.getByText(/🔴 Disconnected/)).toBeInTheDocument()
    expect(screen.queryByText(/Live/)).not.toBeInTheDocument()
  })

  it('shows the running, stale and lost counts', () => {
    const value = (label: string) =>
      screen.getByText(label, { selector: 'p' }).parentElement!.nextElementSibling as HTMLElement
    const { unmount } = renderPage()
    expect(value('Running')).toHaveTextContent('1')
    expect(value('Stale')).toHaveTextContent('1')
    expect(value('Lost')).toHaveTextContent('1')
    unmount()
    setTasks(bare)
    renderPage()
    expect(value('Stale')).toHaveTextContent('0')
    expect(value('Lost')).toHaveTextContent('0')
  })

  it('renders no stray comment text in the stat grid or table rows', () => {
    const { container } = renderPage()
    expect(container.textContent).not.toContain('Stryker')
    expect(container.textContent).not.toContain('//')
    for (const tr of container.querySelectorAll('tbody tr')) {
      expect([...tr.childNodes].every((n) => n.nodeType === Node.ELEMENT_NODE)).toBe(true)
    }
  })

  it('updates counts and filter options when the tasks change', () => {
    setTasks(bare)
    const ui = () => (
      <MemoryRouter initialEntries={['/running']}>
        <RunningPage />
      </MemoryRouter>
    )
    const { rerender } = render(ui())
    setTasks(bare, { ...full, taskId: 'f2', knight: 'arthur' }, { ...bare, taskId: 'b2', chainName: 'alpha' })
    rerender(ui())
    expect(screen.getAllByRole('row')).toHaveLength(4)
    expect(screen.getByText('Stale', { selector: 'p' }).parentElement!.nextElementSibling).toHaveTextContent('1')
    expect(within(screen.getByLabelText('Filter by knight')).getAllByRole('option').map((o) => o.textContent)).toEqual(['All', 'arthur', 'kay'])
    expect(within(screen.getByLabelText('Filter by chain')).getAllByRole('option').map((o) => o.textContent)).toEqual(['All', 'alpha', 'deploy'])
  })
})

describe('RunningPage filters', () => {
  it('lists knights and chains sorted without duplicates', () => {
    setTasks(
      { ...bare, taskId: 'a', knight: 'zed', chainName: 'zz' },
      { ...bare, taskId: 'b', knight: 'amy', chainName: 'bb' },
      { ...bare, taskId: 'c', knight: 'zed', chainName: 'aa' },
      { ...bare, taskId: 'd', knight: 'amy', chainName: 'bb' },
    )
    renderPage()
    const opts = (label: string) => within(screen.getByLabelText(label)).getAllByRole('option').map((o) => o.textContent)
    expect(opts('Filter by knight')).toEqual(['All', 'amy', 'zed'])
    expect(opts('Filter by chain')).toEqual(['All', 'aa', 'bb', 'zz'])
  })

  it('keeps a knight or chain from the URL that no task has', () => {
    renderPage('/running?knight=ghost&chain=nochain')
    expect(screen.getByRole('option', { name: 'ghost' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'nochain' })).toBeInTheDocument()
    expect(screen.getByText('No tasks match these filters.')).toBeInTheDocument()
  })

  it('does not add a duplicate option for a knight or chain that is listed', () => {
    renderPage('/running?knight=galahad&chain=pr-pipeline')
    expect(screen.getAllByRole('option', { name: 'galahad' })).toHaveLength(1)
    expect(screen.getAllByRole('option', { name: 'pr-pipeline' })).toHaveLength(1)
  })

  it('has no extra option when no knight or chain is chosen', () => {
    renderPage()
    expect(within(screen.getByLabelText('Filter by knight')).getAllByRole('option')).toHaveLength(3)
    expect(within(screen.getByLabelText('Filter by chain')).getAllByRole('option')).toHaveLength(2)
  })

  it('accepts a valid status from the URL and ignores an unknown one', () => {
    const { unmount } = renderPage('/running?status=running')
    expect(screen.getAllByRole('row')).toHaveLength(2)
    unmount()
    renderPage('/running?status=bogus')
    expect(screen.getAllByRole('row')).toHaveLength(4)
  })

  it('tells filtered-out from empty', () => {
    renderPage('/running?knight=ghost')
    expect(screen.getByText('No tasks match these filters.')).toBeInTheDocument()
    expect(screen.queryByText('Nothing is running right now.')).not.toBeInTheDocument()
  })
})

describe('RunningPage detail panel', () => {
  it('shows every registry detail', () => {
    setTasks(full)
    renderPage('/live?task=task-aaaaaaaaaaaa-long')
    const dl = screen.getByLabelText('Running status')
    const pairs = Array.from(dl.querySelectorAll('dt')).map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])
    expect(pairs).toEqual([
      ['Status', 'stale'],
      ['Reason', 'Max deliveries reached'],
      ['Node', 'node-7'],
      ['Slot', '1 of 4'],
      ['Heartbeat age', expect.stringMatching(/^\d+s$/)],
      ['Turns', '7'],
      ['Tokens', '1,200 in / 34 out'],
    ])
  })

  it('shows dashes for missing details and no reason', () => {
    setTasks(bare)
    renderPage('/live?task=task-bare')
    const dl = screen.getByLabelText('Running status')
    const pairs = Array.from(dl.querySelectorAll('dt')).map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])
    expect(pairs).toEqual([
      ['Status', 'running'], ['Node', '—'], ['Slot', '—'], ['Heartbeat age', '—'], ['Turns', '—'], ['Tokens', '—'],
    ])
  })

  it('shows a slot without concurrency as the bare number', () => {
    setTasks({ ...bare, slot: 2 })
    renderPage('/live?task=task-bare')
    const dl = screen.getByLabelText('Running status')
    const pairs = Array.from(dl.querySelectorAll('dt')).map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])
    expect(pairs).toContainEqual(['Slot', '2'])
  })

  it('shows a slot with concurrency as "slot of concurrency"', () => {
    setTasks({ ...bare, slot: 0, concurrency: 3 })
    renderPage('/live?task=task-bare')
    const dl = screen.getByLabelText('Running status')
    const pairs = Array.from(dl.querySelectorAll('dt')).map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])
    expect(pairs).toContainEqual(['Slot', '0 of 3'])
  })

  it('shows a slot without concurrency, a zero turn count and a half-known token count', () => {
    setTasks({ ...bare, slot: 2, turns: 0, outputTokens: 5 })
    renderPage('/live?task=task-bare')
    const dl = screen.getByLabelText('Running status')
    expect(dl).toHaveTextContent('Slot2')
    expect(dl).toHaveTextContent('Turns0')
    expect(dl).toHaveTextContent('Tokens0 in / 5 out')
  })

  it('shows input tokens when output tokens are unknown', () => {
    setTasks({ ...bare, inputTokens: 9 })
    renderPage('/live?task=task-bare')
    expect(screen.getByLabelText('Running status')).toHaveTextContent('Tokens9 in / 0 out')
  })

  it('remembers the last selected task only for that task', async () => {
    const user = userEvent.setup()
    function Nav() {
      const navigate = useNavigate()
      return <button onClick={() => navigate('/live?task=ghost')}>go-ghost</button>
    }
    const ui = () => (
      <MemoryRouter initialEntries={['/live']}>
        <Nav />
        <RunningPage />
      </MemoryRouter>
    )
    const { rerender } = render(ui())
    await user.click(screen.getByText('lancelot-xyz'))
    state = { ...state, tasks: new Map() }
    rerender(ui())
    expect(within(screen.getByRole('dialog')).getByText('lancelot-xyz')).toBeInTheDocument()
    await user.click(screen.getByText('go-ghost'))
    expect(screen.getByRole('dialog', { name: 'Task activity ghost' })).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).queryByText('lancelot-xyz')).not.toBeInTheDocument()
  })

  it('titles a row with its reason', () => {
    renderPage()
    expect(screen.getByText('galahad-dead').closest('tr')).toHaveAttribute('title', 'Pod gone')
    expect(screen.getByText('lancelot-xyz').closest('tr')).not.toHaveAttribute('title')
  })
})
