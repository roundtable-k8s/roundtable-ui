import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act, fireEvent, within, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TaskActivityPanel, type TaskActivityHint } from './TaskActivityPanel'
import type { NatsEvent } from '../hooks/useWebSocket'
import { resetPolledStore } from '../lib/polledStore'

let listener: ((data: unknown) => void) | null = null
const send = vi.fn(() => true)
let feed: NatsEvent[] = []
let connected = true
vi.mock('../hooks/useWebSocket', () => ({
  useWebSocket: () => ({
    connected,
    events: feed,
    send,
    subscribeTopic: (_t: string, fn: (d: unknown) => void) => {
      listener = fn
      return () => { listener = null }
    },
  }),
}))

const apiGet = vi.fn()
vi.mock('../lib/api', () => ({ apiGet: (...a: unknown[]) => apiGet(...a) }))

const T = 'task-1'
const ev = (seq: number, type: string, extra: Record<string, unknown> = {}) => ({
  v: 1, type, seq, taskId: T, knight: 'Galahad', pod: 'galahad-abc', runId: 'run-9', chainName: 'pr', stepName: 'impl',
  model: 'opus', ts: '2026-11-24T10:00:00.000Z', ...extra,
})
const push = (data: unknown) => act(() => listener!(data))

function renderPanel(hint?: TaskActivityHint) {
  return render(
    <MemoryRouter>
      <TaskActivityPanel taskId={T} hint={hint} onClose={() => {}} />
    </MemoryRouter>,
  )
}

/** An event carrying only the fields the wire contract requires. */
const bare = (seq: number, type: string, extra: Record<string, unknown> = {}) => ({ v: 1, type, seq, taskId: T, ...extra })
const TS = '2026-11-24T10:00:00.000Z'
const TS2 = '2026-11-24T11:22:33.000Z'
const time = (ts: string) => new Date(ts).toLocaleTimeString()
/** The value cell next to a header label. */
const headerValue = (label: string) => within(screen.getByLabelText('Task details')).getByText(label).nextElementSibling as HTMLElement
const tool = () => document.querySelector('[data-kind="tool"]') as HTMLElement

/** jsdom has no layout: fake the scroll geometry of the timeline. */
function fakeScroll(el: HTMLElement, { scrollHeight, clientHeight }: { scrollHeight: number; clientHeight: number }) {
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => scrollHeight })
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => clientHeight })
}

beforeEach(() => {
  resetPolledStore()
  listener = null
  feed = []
  connected = true
  send.mockClear()
  apiGet.mockReset()
  apiGet.mockResolvedValue({ podName: 'galahad-abc' })
})

describe('TaskActivityPanel', () => {
  it('subscribes, renders the backlog then live events with header details', () => {
    renderPanel()
    expect(screen.getByRole('dialog', { name: `Task activity ${T}` })).toBeInTheDocument()
    expect(send).toHaveBeenCalledWith({ subscribe: 'activity', taskId: T })
    push({ op: 'backlog', taskId: T, events: [
      ev(1, 'task.started'),
      ev(2, 'assistant.message', { preview: 'I will run the tests' }),
      ev(3, 'tool.started', { tool: 'Bash', toolCallId: 'c1', argsSummary: 'npm test' }),
    ] })
    const header = screen.getByLabelText('Task details')
    expect(within(header).getByText('galahad-abc')).toBeInTheDocument()
    expect(within(header).getByText('run-9')).toBeInTheDocument()
    expect(within(header).getByText('opus')).toBeInTheDocument()
    expect(within(header).getByRole('link')).toHaveAttribute('href', '/chains?chain=pr')
    expect(screen.getByText('I will run the tests')).toBeInTheDocument()
    expect(screen.getByText('running…')).toBeInTheDocument()

    push({ op: 'event', taskId: T, event: ev(4, 'tool.finished', { tool: 'Bash', toolCallId: 'c1', durationMs: 4200, isError: true, outputPreview: 'exit 1' }) })
    push({ op: 'event', taskId: T, event: ev(5, 'task.heartbeat', { costUsd: 0.42 }) })
    const tool = document.querySelector('[data-kind="tool"]')!
    expect(tool).toHaveAttribute('data-state', 'error')
    expect(within(tool as HTMLElement).getByText('4.2s')).toBeInTheDocument()
    expect(within(tool as HTMLElement).getByText('exit 1')).toBeInTheDocument()
    expect(within(header).getByText('$0.42')).toBeInTheDocument()
  })

  it('shows gap and truncation markers', () => {
    renderPanel()
    push({ op: 'backlog', taskId: T, truncated: 37, events: [ev(38, 'assistant.message', { preview: 'a' }), ev(41, 'assistant.message', { preview: 'b' })] })
    expect(screen.getByText('37 earlier events no longer buffered')).toBeInTheDocument()
    expect(screen.getByText('2 events missed (seq 39–40)')).toBeInTheDocument()
    push({ op: 'gap', taskId: T, fromSeq: 42, toSeq: 42, count: 1 })
    expect(screen.getByText('1 event missed (seq 42)')).toBeInTheDocument()
  })

  it('renders hostile content as inert text', () => {
    renderPanel()
    push({ op: 'backlog', taskId: T, events: [
      ev(1, 'assistant.message', { preview: '<img src=x onerror=alert(1)> [x](javascript:alert(1)) \u001b[31mred' }),
    ] })
    const timeline = screen.getByLabelText('Activity timeline')
    expect(timeline.querySelector('img')).toBeNull()
    expect(timeline.querySelector('a')).toBeNull()
    expect(screen.getByText('<img src=x onerror=alert(1)> [x](javascript:alert(1)) red')).toBeInTheDocument()
  })

  it('auto-scrolls to new events, pauses while scrolled up, and resumes', () => {
    renderPanel()
    const box = screen.getByTestId('activity-timeline')
    fakeScroll(box, { scrollHeight: 1000, clientHeight: 200 })
    push({ op: 'backlog', taskId: T, events: [ev(1, 'task.started')] })
    expect(box.scrollTop).toBe(1000)

    // user scrolls up
    box.scrollTop = 100
    fireEvent.scroll(box)
    fakeScroll(box, { scrollHeight: 1200, clientHeight: 200 })
    push({ op: 'event', taskId: T, event: ev(2, 'assistant.message', { preview: 'more' }) })
    expect(box.scrollTop).toBe(100)
    const resume = screen.getByRole('button', { name: /1 new — resume auto-scroll/ })

    fireEvent.click(resume)
    expect(box.scrollTop).toBe(1200)
    expect(screen.queryByRole('button', { name: /resume auto-scroll/ })).not.toBeInTheDocument()
    fakeScroll(box, { scrollHeight: 1400, clientHeight: 200 })
    push({ op: 'event', taskId: T, event: ev(3, 'assistant.message', { preview: 'again' }) })
    expect(box.scrollTop).toBe(1400)
  })

  it('clears the unseen counter when the user scrolls back to the bottom', () => {
    renderPanel()
    const box = screen.getByTestId('activity-timeline')
    fakeScroll(box, { scrollHeight: 1000, clientHeight: 200 })
    push({ op: 'backlog', taskId: T, events: [ev(1, 'task.started')] })
    box.scrollTop = 100
    fireEvent.scroll(box)
    fakeScroll(box, { scrollHeight: 1200, clientHeight: 200 })
    push({ op: 'event', taskId: T, event: ev(2, 'assistant.message', { preview: 'more' }) })
    expect(screen.getByRole('button', { name: '1 new — resume auto-scroll' })).toBeInTheDocument()

    box.scrollTop = 1000
    fireEvent.scroll(box)
    expect(screen.queryByRole('button', { name: /resume auto-scroll/ })).not.toBeInTheDocument()

    box.scrollTop = 100
    fireEvent.scroll(box)
    expect(screen.getByRole('button', { name: 'Resume auto-scroll' })).toBeInTheDocument()
  })

  it('after finish links the result and the transcript while the pod exists', async () => {
    feed = [{ type: 'result', subject: 'fleet.results.task-1', timestamp: '2026-11-24T10:01:00Z', data: { task_id: T, knight: 'Galahad', success: true, result: 'All done' } }]
    renderPanel()
    push({ op: 'backlog', taskId: T, finished: true, events: [ev(1, 'task.started'), ev(2, 'task.finished', { success: true, durationMs: 60000 })] })
    expect(screen.getByText('All done')).toBeInTheDocument()
    const link = await screen.findByRole('link', { name: 'Open full session transcript' })
    expect(link).toHaveAttribute('href', '/sessions?knight=galahad&pod=galahad-abc&runId=run-9')
    expect(apiGet).toHaveBeenCalledWith('/api/fleet/galahad', expect.anything())
  })

  it('says the transcript is gone when the pod no longer exists', async () => {
    apiGet.mockResolvedValue({ podName: 'galahad-new' })
    renderPanel()
    push({ op: 'backlog', taskId: T, finished: true, events: [ev(1, 'task.finished', { success: false, errorClass: 'timeout' })] })
    await waitFor(() => expect(screen.getByText(/Session transcript unavailable/)).toBeInTheDocument())
    expect(screen.getByText('Task failed')).toBeInTheDocument()
  })

  it('treats a failed pod lookup as a gone transcript, not a live one', async () => {
    apiGet.mockRejectedValue(new Error('HTTP 500'))
    renderPanel()
    push({ op: 'backlog', taskId: T, finished: true, events: [ev(1, 'task.finished', { success: true })] })
    await waitFor(() => expect(screen.getByText(/Session transcript unavailable/)).toBeInTheDocument())
    expect(screen.queryByRole('link', { name: 'Open full session transcript' })).toBeNull()
  })

  it('unsubscribes on unmount', () => {
    const { unmount } = renderPanel()
    unmount()
    expect(send).toHaveBeenCalledWith({ unsubscribe: 'activity', taskId: T })
  })

  describe('header', () => {
    it('shows a dash for every value the stream has not delivered', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [bare(1, 'assistant.message', { preview: 'x' })] })
      for (const label of ['Knight', 'Pod', 'Run ID', 'Chain / step', 'Model', 'Cost']) {
        expect(headerValue(label)).toHaveTextContent(/^—$/)
      }
      expect(headerValue('Task ID')).toHaveTextContent(T)
      expect(headerValue('Elapsed')).toHaveTextContent(/^—$/)
      expect(within(screen.getByLabelText('Task details')).queryByText('Duration')).toBeNull()
    })

    it('shows the values from the stream, the step beside the chain, and a zero cost', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [ev(1, 'task.started'), ev(2, 'task.heartbeat', { costUsd: 0 })] })
      expect(headerValue('Knight')).toHaveTextContent(/^Galahad$/)
      expect(headerValue('Pod')).toHaveTextContent(/^galahad-abc$/)
      expect(headerValue('Run ID')).toHaveTextContent(/^run-9$/)
      expect(headerValue('Chain / step')).toHaveTextContent(/^pr \/ impl$/)
      expect(headerValue('Model')).toHaveTextContent(/^opus$/)
      expect(headerValue('Cost')).toHaveTextContent('$0.00')
    })

    it('omits the step when there is none and labels a finished task Duration', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [
        bare(1, 'task.started', { chainName: 'pr' }),
        bare(2, 'task.finished', { success: true, durationMs: 4200 }),
      ] })
      expect(headerValue('Chain / step')).toHaveTextContent(/^pr$/)
      expect(headerValue('Duration')).toHaveTextContent('4.2s')
      expect(within(screen.getByLabelText('Task details')).queryByText('Elapsed')).toBeNull()
    })

    it('fills gaps from the hint without overriding the stream or accepting empty values', () => {
      renderPanel({ knight: 'Percival', pod: 'percival-1', runId: '', chainName: 'hint-chain', model: 'hint-model', costUsd: 0 })
      push({ op: 'backlog', taskId: T, events: [bare(1, 'assistant.message', { knight: 'Galahad', preview: 'x' })] })
      expect(headerValue('Knight')).toHaveTextContent(/^Galahad$/)
      expect(headerValue('Pod')).toHaveTextContent(/^percival-1$/)
      expect(headerValue('Run ID')).toHaveTextContent(/^—$/)
      expect(headerValue('Chain / step')).toHaveTextContent(/^hint-chain$/)
      expect(headerValue('Model')).toHaveTextContent(/^hint-model$/)
      expect(headerValue('Cost')).toHaveTextContent('$0.00')
    })

    it('ignores a hint value that is null', () => {
      renderPanel({ model: undefined, node: undefined, stepName: undefined })
      push({ op: 'backlog', taskId: T, events: [bare(1, 'assistant.message', { preview: 'x' })] })
      expect(headerValue('Model')).toHaveTextContent(/^—$/)
    })
  })

  describe('tool calls', () => {
    it('shows a running tool with its arguments and start time', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [bare(1, 'tool.started', { tool: 'Bash', toolCallId: 'c', argsSummary: 'npm test', ts: TS })] })
      const li = tool()
      expect(li).toHaveAttribute('data-state', 'running')
      expect(within(li).getByLabelText('running')).toBeInTheDocument()
      expect(within(li).getByText('running…')).toBeInTheDocument()
      expect(within(li).getByText('npm test')).toBeInTheDocument()
      expect(within(li).getByText(time(TS))).toBeInTheDocument()
      expect(li).toHaveClass('rounded-lg', 'border-purple-500/20')
      expect(within(li).getByText('Bash')).toHaveClass('font-medium', 'text-gray-200')
      expect(within(li).queryByText('error')).toBeNull()
      expect(within(li).queryByText('truncated')).toBeNull()
    })

    it('marks an unfinished tool of a finished task as unknown', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, finished: true, events: [bare(1, 'tool.started', { tool: 'Bash', toolCallId: 'c' })] })
      const li = tool()
      expect(li).toHaveAttribute('data-state', 'unknown')
      expect(within(li).getByText('no finish event')).toBeInTheDocument()
      expect(within(li).queryByLabelText('running')).toBeNull()
      expect(within(li).queryByLabelText('error')).toBeNull()
      expect(li.querySelector('svg')).toHaveClass('text-gray-400')
      expect(li.querySelector('.whitespace-nowrap')).toBeNull()
    })

    it('shows a successful tool with its duration, output and no error marks', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [
        bare(1, 'tool.started', { tool: 'Bash', toolCallId: 'c', ts: TS }),
        bare(2, 'tool.finished', { tool: 'Bash', toolCallId: 'c', durationMs: 4200, outputPreview: 'all green', ts: TS2 }),
      ] })
      const li = tool()
      expect(li).toHaveAttribute('data-state', 'ok')
      expect(within(li).getByText('4.2s')).toBeInTheDocument()
      expect(within(li).queryByText('no finish event')).toBeNull()
      expect(within(li).queryByText('running…')).toBeNull()
      expect(within(li).queryByLabelText('running')).toBeNull()
      expect(within(li).queryByLabelText('error')).toBeNull()
      expect(within(li).queryByText('error')).toBeNull()
      expect(li.querySelector('svg')).toHaveClass('text-purple-400')
      // the start time wins over the finish time
      expect(within(li).getByText(time(TS))).toBeInTheDocument()
      expect(within(li).queryByText(time(TS2))).toBeNull()
      expect(li).toHaveClass('border-purple-500/20')
      expect(li).not.toHaveClass('border-red-500/40')
      expect(within(li).getByText('Bash')).toHaveClass('text-gray-200')
      expect(within(li).getByText('all green')).toHaveClass('mt-1', 'text-gray-400', 'border-roundtable-steel')
      // no arguments were sent: only the output block is rendered
      expect(li.querySelectorAll('pre')).toHaveLength(1)
    })

    it('shows a failed tool as an error', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [
        bare(1, 'tool.started', { tool: 'Bash', toolCallId: 'c' }),
        bare(2, 'tool.finished', { tool: 'Bash', toolCallId: 'c', durationMs: 10, isError: true, outputPreview: 'exit 1' }),
      ] })
      const li = tool()
      expect(li).toHaveAttribute('data-state', 'error')
      expect(within(li).getByLabelText('error')).toBeInTheDocument()
      expect(within(li).getByText('error')).toBeInTheDocument()
      expect(li).toHaveClass('border-red-500/40', 'bg-red-500/5')
      expect(within(li).getByText('Bash')).toHaveClass('text-red-300')
      expect(within(li).getByText('exit 1')).toHaveClass('text-red-300/90', 'border-red-500/40')
    })

    it('shows a finish event that has no start, using its own time and flags', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [bare(1, 'tool.finished', { tool: 'Read', durationMs: 5, ts: TS2, truncated: true })] })
      const li = tool()
      expect(within(li).getByText('Read')).toBeInTheDocument()
      expect(within(li).getByText(time(TS2))).toBeInTheDocument()
      expect(within(li).getByText('truncated')).toBeInTheDocument()
      expect(li.querySelectorAll('pre')).toHaveLength(0)
    })

    it('shows the truncated badge when only the start was cut', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [
        bare(1, 'tool.started', { tool: 'Bash', toolCallId: 'c', truncated: true }),
        bare(2, 'tool.finished', { tool: 'Bash', toolCallId: 'c', durationMs: 1 }),
      ] })
      expect(within(tool()).getByText('truncated')).toBeInTheDocument()
    })

    it('shows the truncated badge when only the finish was cut', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [
        bare(1, 'tool.started', { tool: 'Bash', toolCallId: 'c' }),
        bare(2, 'tool.finished', { tool: 'Bash', toolCallId: 'c', durationMs: 1, truncated: true }),
      ] })
      expect(within(tool()).getByText('truncated')).toBeInTheDocument()
    })

    it('falls back to the finish time when the start has none', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [
        bare(1, 'tool.started', { tool: 'Bash', toolCallId: 'c' }),
        bare(2, 'tool.finished', { tool: 'Bash', toolCallId: 'c', durationMs: 1, ts: TS2 }),
      ] })
      expect(within(tool()).getByText(time(TS2))).toBeInTheDocument()
    })
  })

  describe('timeline rows', () => {
    it('uses the singular for one buffered-out event', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, truncated: 1, events: [ev(2, 'assistant.message', { preview: 'a' })] })
      expect(screen.getByText('1 earlier event no longer buffered')).toBeInTheDocument()
    })

    it('shows the started row with pod, queue time and time of day', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [bare(1, 'task.started', { pod: 'galahad-abc', queuedFor: 5000, ts: TS })] })
      const li = document.querySelector('[data-kind="started"]') as HTMLElement
      expect(li).toHaveTextContent('Task started on galahad-abc')
      expect(within(li).getByText('(queued 5.0s)')).toBeInTheDocument()
      expect(within(li).getByText(time(TS))).toBeInTheDocument()
      expect(document.querySelector('[data-kind="message"]')).toBeNull()
    })

    it('shows a zero queue time and omits absent parts of the started row', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [bare(1, 'task.started', { queuedFor: 0 })] })
      const li = document.querySelector('[data-kind="started"]') as HTMLElement
      expect(within(li).getByText('(queued 0ms)')).toBeInTheDocument()
      expect(li).not.toHaveTextContent(' on ')
      expect(li.querySelector('.ml-auto')).toBeNull()
    })

    it('omits the queue time when the task did not wait', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [bare(1, 'task.started', { pod: 'p' })] })
      const li = document.querySelector('[data-kind="started"]') as HTMLElement
      expect(li).not.toHaveTextContent('queued')
    })

    it('shows the message badge and time only when present', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [
        bare(1, 'assistant.message', { preview: 'first', truncated: true, ts: TS }),
        bare(2, 'assistant.message', { preview: 'second' }),
      ] })
      const [a, b] = Array.from(document.querySelectorAll('[data-kind="message"]')) as HTMLElement[]
      expect(within(a).getByText('truncated')).toBeInTheDocument()
      expect(within(a).getByText(time(TS))).toBeInTheDocument()
      expect(within(b).queryByText('truncated')).toBeNull()
      expect(b.querySelector('.ml-auto')).toBeNull()
    })

    it('says so when content capture is off', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [bare(1, 'assistant.message')] })
      expect(screen.getByText(/No preview/)).toBeInTheDocument()
    })

    it('shows a finished task with its duration and time, and no error class', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [bare(1, 'task.finished', { success: true, errorClass: 'oops', durationMs: 4200, ts: TS })] })
      const li = document.querySelector('[data-kind="finished"]') as HTMLElement
      expect(li).toHaveTextContent('Task finished')
      expect(li).toHaveClass('flex', 'items-center', 'text-green-300')
      expect(li).not.toHaveTextContent('oops')
      expect(within(li).getByText('in 4.2s')).toBeInTheDocument()
      expect(within(li).getByText(time(TS))).toBeInTheDocument()
    })

    it('treats a finish without a success flag as finished', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [bare(1, 'task.finished')] })
      const li = document.querySelector('[data-kind="finished"]') as HTMLElement
      expect(li).toHaveTextContent('Task finished')
      expect(li).not.toHaveTextContent('in ')
      expect(li.querySelector('.ml-auto')).toBeNull()
    })

    it('shows a failed task with its error class and red styling', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [bare(1, 'task.finished', { success: false, errorClass: 'timeout', durationMs: 0 })] })
      const li = document.querySelector('[data-kind="finished"]') as HTMLElement
      expect(li).toHaveTextContent('Task failed')
      expect(li).toHaveClass('text-red-300')
      expect(within(li).getByText('(timeout)')).toBeInTheDocument()
      expect(within(li).getByText('in 0ms')).toBeInTheDocument()
    })

    it('shows a failed task without an error class', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [bare(1, 'task.finished', { success: false })] })
      const li = document.querySelector('[data-kind="finished"]') as HTMLElement
      expect(li).toHaveTextContent(/^Task failed$/)
    })
  })

  describe('after finish', () => {
    const resultEvent = (data: Record<string, unknown>, subject = 'fleet.results.task-1'): NatsEvent =>
      ({ type: 'result', subject, timestamp: '2026-11-24T10:01:00Z', data })

    it('shows the result of this task only, from the first matching result event', () => {
      feed = [
        { type: 'task', subject: 'fleet.tasks.dom.task-1', timestamp: '1', data: { success: false, result: 'WRONG-TASK-EVENT' } },
        resultEvent({ task_id: 'other', success: false, result: 'WRONG-OTHER' }, 'fleet.results.other'),
        resultEvent({ task_id: T, success: false, result: 'it broke' }),
        resultEvent({ task_id: T, success: true, result: 'second' }),
      ]
      renderPanel()
      push({ op: 'backlog', taskId: T, finished: true, events: [bare(1, 'task.finished')] })
      const section = screen.getByLabelText('After finish')
      expect(within(section).getByText('it broke')).toBeInTheDocument()
      expect(within(section).queryByText('WRONG-TASK-EVENT')).toBeNull()
      expect(within(section).queryByText('WRONG-OTHER')).toBeNull()
      expect(within(section).queryByText('second')).toBeNull()
      expect(within(section).getByText('Failed')).toHaveClass('text-red-400')
      expect(within(section).queryByText('Succeeded')).toBeNull()
      expect(within(section).queryByText(/not in the recent feed/)).toBeNull()
    })

    it('shows success in green, also when the result carries no flag', () => {
      feed = [resultEvent({ task_id: T, result: 'fine' })]
      renderPanel()
      push({ op: 'backlog', taskId: T, finished: true, events: [bare(1, 'task.finished')] })
      expect(screen.getByText('Succeeded')).toHaveClass('text-green-400')
      expect(screen.queryByText('Failed')).toBeNull()
    })

    it('shows no result text when the result is not a string', () => {
      feed = [resultEvent({ task_id: T, success: true, result: { n: 42 } })]
      renderPanel()
      push({ op: 'backlog', taskId: T, finished: true, events: [bare(1, 'task.finished')] })
      const section = screen.getByLabelText('After finish')
      expect(section).toHaveTextContent('Succeeded')
      expect(section).not.toHaveTextContent('42')
      expect(section.querySelectorAll('pre')).toHaveLength(1)
      expect(section.querySelector('pre')).toHaveTextContent(/^$/)
    })

    it('points to the message flow while the result is missing, and picks it up when it arrives', () => {
      const { rerender } = renderPanel()
      push({ op: 'backlog', taskId: T, finished: true, events: [bare(1, 'task.finished')] })
      expect(screen.getByText(/The result is not in the recent feed yet/)).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Message Flow' })).toHaveAttribute('href', '/live?tab=flow')

      feed = [resultEvent({ task_id: T, success: true, result: 'late result' })]
      rerender(
        <MemoryRouter>
          <TaskActivityPanel taskId={T} hint={undefined} onClose={() => {}} />
        </MemoryRouter>,
      )
      expect(screen.getByText('late result')).toBeInTheDocument()
      expect(screen.queryByText(/not in the recent feed/)).toBeNull()
    })

    it('looks up no pod and shows no transcript state without both knight and pod', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, finished: true, events: [bare(1, 'task.finished', { knight: 'Galahad' })] })
      expect(apiGet).not.toHaveBeenCalled()
      expect(screen.queryByText(/Session transcript unavailable/)).toBeNull()
      expect(screen.queryByRole('link', { name: 'Open full session transcript' })).toBeNull()
    })

    it('does not look up a pod for a pod without a knight', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, finished: true, events: [bare(1, 'task.finished', { pod: 'galahad-abc' })] })
      expect(apiGet).not.toHaveBeenCalled()
      expect(screen.queryByText(/Session transcript/)).toBeNull()
      expect(screen.queryByRole('link', { name: 'Open full session transcript' })).toBeNull()
    })

    it('shows neither link nor notice while the pod lookup is pending', () => {
      apiGet.mockReturnValue(new Promise(() => {}))
      renderPanel()
      push({ op: 'backlog', taskId: T, finished: true, events: [ev(1, 'task.finished')] })
      expect(apiGet).toHaveBeenCalled()
      expect(screen.queryByText(/Session transcript unavailable/)).toBeNull()
      expect(screen.queryByRole('link', { name: 'Open full session transcript' })).toBeNull()
    })

    it('names the gone pod in the notice', async () => {
      apiGet.mockResolvedValue({ podName: 'galahad-new' })
      renderPanel()
      push({ op: 'backlog', taskId: T, finished: true, events: [ev(1, 'task.finished')] })
      await waitFor(() => expect(screen.getByText(/Session transcript unavailable/)).toBeInTheDocument())
      expect(within(screen.getByText(/Session transcript unavailable/)).getByText('galahad-abc').tagName).toBe('CODE')
      expect(screen.queryByRole('link', { name: 'Open full session transcript' })).toBeNull()
    })

    it('does not show the section for a live task', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [ev(1, 'task.started')] })
      expect(screen.queryByLabelText('After finish')).toBeNull()
    })
  })

  describe('scrolling', () => {
    function setup() {
      renderPanel()
      const box = screen.getByTestId('activity-timeline')
      fakeScroll(box, { scrollHeight: 1000, clientHeight: 200 })
      push({ op: 'backlog', taskId: T, events: [ev(1, 'task.started')] })
      return box
    }
    const msg = (seq: number) => ({ op: 'event', taskId: T, event: ev(seq, 'assistant.message', { preview: `m${seq}` }) })

    it('counts as at the bottom exactly at the slack distance, and not one pixel above', () => {
      const box = setup()
      box.scrollTop = 768 // 1000 - 768 - 200 = 32
      fireEvent.scroll(box)
      expect(screen.queryByRole('button', { name: /resume auto-scroll/i })).toBeNull()
      box.scrollTop = 767 // 33 from the bottom
      fireEvent.scroll(box)
      expect(screen.getByRole('button', { name: 'Resume auto-scroll' })).toBeInTheDocument()
    })

    it('keeps the unseen count while the user stays scrolled up', () => {
      const box = setup()
      box.scrollTop = 100
      fireEvent.scroll(box)
      fakeScroll(box, { scrollHeight: 1200, clientHeight: 200 })
      push(msg(2))
      expect(screen.getByRole('button', { name: '1 new — resume auto-scroll' })).toBeInTheDocument()
      box.scrollTop = 90
      fireEvent.scroll(box)
      expect(screen.getByRole('button', { name: '1 new — resume auto-scroll' })).toBeInTheDocument()
    })

    it('starts counting from zero after resuming', () => {
      const box = setup()
      box.scrollTop = 100
      fireEvent.scroll(box)
      push(msg(2))
      push(msg(3))
      expect(screen.getByRole('button', { name: '2 new — resume auto-scroll' })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: '2 new — resume auto-scroll' }))
      box.scrollTop = 100
      fireEvent.scroll(box)
      expect(screen.getByRole('button', { name: 'Resume auto-scroll' })).toBeInTheDocument()
      push(msg(4))
      expect(screen.getByRole('button', { name: '1 new — resume auto-scroll' })).toBeInTheDocument()
    })

    it('does not lower the unseen count when the timeline shrinks', () => {
      const box = setup()
      box.scrollTop = 100
      fireEvent.scroll(box)
      push(msg(2))
      push(msg(3))
      push(msg(4))
      expect(screen.getByRole('button', { name: '3 new — resume auto-scroll' })).toBeInTheDocument()
      push({ op: 'backlog', taskId: T, events: [ev(1, 'task.started'), ev(2, 'assistant.message', { preview: 'm2' }), ev(3, 'assistant.message', { preview: 'm3' })] })
      expect(screen.getByRole('button', { name: '3 new — resume auto-scroll' })).toBeInTheDocument()
    })
  })

  describe('states', () => {
    it('shows a stream error as an alert', () => {
      renderPanel()
      expect(screen.queryByRole('alert')).toBeNull()
      push({ op: 'error', taskId: T, error: 'boom' })
      expect(screen.getByRole('alert')).toHaveTextContent('Activity stream: boom')
    })

    it('waits for the connection while offline and not loaded', () => {
      connected = false
      renderPanel()
      expect(screen.getByText('Waiting for the live connection…')).toBeInTheDocument()
      expect(screen.queryByText('Loading activity…')).toBeNull()
      expect(screen.queryByText(/Disconnected/)).toBeNull()
    })

    it('shows loading once connected and before the backlog', () => {
      renderPanel()
      expect(screen.getByRole('status')).toHaveTextContent('Loading activity…')
      expect(screen.queryByText('Waiting for the live connection…')).toBeNull()
      expect(screen.queryByText(/No activity yet/)).toBeNull()
    })

    it('shows an empty state after an empty backlog, and the list once events exist', () => {
      renderPanel()
      push({ op: 'backlog', taskId: T, events: [] })
      expect(screen.getByText(/No activity yet/)).toBeInTheDocument()
      expect(screen.queryByLabelText('Activity timeline')).toBeNull()
      push({ op: 'event', taskId: T, event: ev(1, 'task.started') })
      expect(screen.queryByText(/No activity yet/)).toBeNull()
      expect(screen.getByLabelText('Activity timeline')).toBeInTheDocument()
    })

    it('warns about a lost connection only once loaded and while the task runs', () => {
      const { rerender } = renderPanel()
      push({ op: 'backlog', taskId: T, events: [ev(1, 'task.started')] })
      expect(screen.queryByText(/Disconnected/)).toBeNull()
      connected = false
      rerender(
        <MemoryRouter>
          <TaskActivityPanel taskId={T} hint={undefined} onClose={() => {}} />
        </MemoryRouter>,
      )
      expect(screen.getByText(/Disconnected — reconnecting/)).toBeInTheDocument()
      expect(screen.queryByText('Waiting for the live connection…')).toBeNull()
      expect(screen.getByLabelText('Activity timeline')).toBeInTheDocument()
    })

    it('does not warn about the connection once the task has finished', () => {
      connected = false
      renderPanel()
      push({ op: 'backlog', taskId: T, finished: true, events: [ev(1, 'task.finished')] })
      expect(screen.queryByText(/Disconnected/)).toBeNull()
    })
  })
})
