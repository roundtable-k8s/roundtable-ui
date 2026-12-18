import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ChatPage, STALE_TURN_MS } from './Chat'
import { parseKnights } from '../lib/chat'
import { resetPolledStore } from '../lib/polledStore'
import { ApiError } from '../lib/api'

const apiPost = vi.fn()
const apiGet = vi.fn()
vi.mock('../lib/api', async () => ({
  ApiError: (await vi.importActual<typeof import('../lib/api')>('../lib/api')).ApiError,
  apiGet: (...a: unknown[]) => apiGet(...a),
  apiPost: (...a: unknown[]) => apiPost(...a),
}))
vi.mock('../components/TaskActivityPanel', () => ({
  TaskActivityPanel: ({ taskId, hint, onClose }: { taskId: string; hint: unknown; onClose: () => void }) => (
    <div data-testid="activity" data-hint={JSON.stringify(hint)}>{taskId}<button onClick={onClose}>Close activity</button></div>
  ),
}))

let taskStatus: Record<string, unknown>

beforeEach(() => {
  apiPost.mockReset()
  apiGet.mockReset()
  taskStatus = { taskId: 't1', status: 'pending' }
  apiGet.mockImplementation((url: string) =>
    Promise.resolve(url === '/api/chat/knights' ? { knights: [{ name: 'rt-ui' }, { name: 'galahad' }] } : taskStatus))
  apiPost.mockResolvedValue({ taskId: 't1', runId: 'run-1', status: 'pending' })
})
afterEach(() => { vi.useRealTimers() })

describe('ChatPage', () => {
  const TRACE = '0af7651916cd43dd8448eb211c80319c'
  it('links a reply to its trace when a trace URL template is configured', async () => {
    resetPolledStore()
    apiGet.mockImplementation((url: string) =>
      url === '/api/chat/knights' ? Promise.resolve({ knights: [{ name: 'galahad' }] })
        : url === '/api/config' ? Promise.resolve({ traceUrlTemplate: 'https://t.example/trace/{traceId}' })
          : Promise.resolve({ taskId: 't1', status: 'succeeded', output: 'hi back', traceId: TRACE }))
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'hello')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    const link = await screen.findByRole('link', { name: /View trace/ }, { timeout: 8000 })
    expect(link).toHaveAttribute('href', `https://t.example/trace/${TRACE}`)
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  }, 15000)

  it('shows no trace link without a configured template', async () => {
    resetPolledStore()
    apiGet.mockImplementation((url: string) =>
      url === '/api/chat/knights' ? Promise.resolve({ knights: [{ name: 'galahad' }] })
        : url === '/api/config' ? Promise.resolve({})
          : Promise.resolve({ taskId: 't1', status: 'succeeded', output: 'hi back', traceId: TRACE }))
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'hello')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    expect(await screen.findByText('hi back', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /View trace/ })).toBeNull()
  }, 15000)

  it('sends a message, shows the pending turn, then the answer', async () => {
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'hello <b>there</b>')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))

    expect(apiPost).toHaveBeenCalledWith('/api/chat/galahad', { message: 'hello <b>there</b>' }, { headers: { 'Idempotency-Key': expect.any(String) } })
    expect(await screen.findByRole('status')).toHaveTextContent('galahad is working')
    // Message is rendered as inert text, not HTML.
    expect(screen.getByText('hello <b>there</b>')).toBeInTheDocument()
    expect(await screen.findByText('run-1')).toBeInTheDocument()

    taskStatus = { taskId: 't1', status: 'succeeded', output: 'hi back', model: 'opus', cost: 0.5, toolCalls: 3 }
    expect(await screen.findByText('hi back', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByText('Model opus')).toBeInTheDocument()
    expect(screen.getByText('$0.50')).toBeInTheDocument()
    expect(screen.getByText('3 tool calls')).toBeInTheDocument()
  })

  it('shows the usage the gateway sends: cost, tokens, turns, tool calls and duration', async () => {
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'hello')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    taskStatus = {
      taskId: 't1', status: 'succeeded', output: 'done', model: 'opus', cost: 0.42, billing: 'api',
      tokens: { input: 1200, output: 300 }, turns: 3, toolCalls: 2, durationMs: 8200,
    }
    expect(await screen.findByText('done', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByText('$0.42')).toBeInTheDocument()
    expect(screen.queryByText('notional')).toBeNull()
    expect(screen.getByText('1.2k in / 300 out')).toBeInTheDocument()
    expect(screen.getByText('3 turns')).toBeInTheDocument()
    expect(screen.getByText('2 tool calls')).toBeInTheDocument()
    expect(screen.getByText(/tool calls/i)).toBeInTheDocument()
    expect(screen.getByText('8.2s')).toBeInTheDocument()
  })

  it('marks the cost of a subscription-billed reply as notional', async () => {
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'hello')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    taskStatus = { taskId: 't1', status: 'succeeded', output: 'sub', cost: 0.3, billing: 'subscription' }
    expect(await screen.findByText('sub', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByText('$0.30')).toBeInTheDocument()
    expect(screen.getByText('notional')).toBeInTheDocument()
    expect(screen.queryByText(/tool calls/i)).toBeNull()
  })

  it('shows no usage labels when the reply carries none', async () => {
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'hello')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    taskStatus = { taskId: 't1', status: 'succeeded', output: 'bare' }
    expect(await screen.findByText('bare', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.queryByText(/\$0\.00|undefined|tool calls|turns?$|notional/)).toBeNull()
  })

  it('flags a reply that hit the usage limit', async () => {
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'hello')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    taskStatus = { taskId: 't1', status: 'failed', error: 'stopped', usageLimited: true }
    expect(await screen.findByText('Usage limit reached', {}, { timeout: 4000 })).toBeInTheDocument()
  })

  it('stops polling and fails the turn when the task is gone (404)', async () => {
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'hi')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    apiGet.mockImplementation((url: string) =>
      url === '/api/chat/knights' ? Promise.resolve({ knights: [] }) : Promise.reject(new ApiError(404, 'not found')))
    expect(await screen.findByText('Task not found on the gateway', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /send/i })).toBeInTheDocument()
  })

  it('continues the conversation with the runId from the URL', async () => {
    render(<MemoryRouter initialEntries={['/chat?knight=galahad&run=run-9']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'again')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    expect(apiPost).toHaveBeenCalledWith('/api/chat/galahad', { message: 'again', runId: 'run-9' }, expect.anything())
  })

  it('shows a failed turn and send errors', async () => {
    apiPost.mockRejectedValueOnce(new Error('Gateway not configured (set GATEWAY_URL)'))
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'x')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    expect(await screen.findByText(/Gateway not configured/)).toBeInTheDocument()
  })

  it('keeps the key when a failed send is retried', async () => {
    apiPost.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 503 }))
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'x')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    expect(await screen.findByText(/boom/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2))
    const keys = apiPost.mock.calls.map((c) => c[2].headers['Idempotency-Key'])
    expect(keys[1]).toBe(keys[0])
  })

  it('opens the activity panel for a turn', async () => {
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'x')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    await act(async () => {})
    await userEvent.click(await screen.findByRole('button', { name: /activity/i }))
    expect(screen.getByTestId('activity')).toHaveTextContent('t1')
  })

  it('sends the knight namespace and labels same-named knights by namespace', async () => {
    apiGet.mockImplementation((url: string) =>
      Promise.resolve(url === '/api/chat/knights'
        ? { knights: [{ name: 'galahad', namespace: 'a' }, { name: 'galahad', namespace: 'b' }, { name: 'rt-ui', namespace: 'a' }] }
        : taskStatus))
    render(<MemoryRouter initialEntries={['/chat']}><ChatPage /></MemoryRouter>)
    expect(await screen.findByRole('option', { name: 'a/galahad' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'b/galahad' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'rt-ui' })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Knight'), 'b/galahad')
    await userEvent.type(await screen.findByLabelText('Message'), 'hi')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    expect(apiPost).toHaveBeenCalledWith('/api/chat/galahad', { message: 'hi', namespace: 'b' }, { headers: { 'Idempotency-Key': expect.any(String) } })
  })

  it('lists knights from the gateway', async () => {
    render(<MemoryRouter initialEntries={['/chat']}><ChatPage /></MemoryRouter>)
    await waitFor(() => expect(screen.getByRole('option', { name: 'galahad' })).toBeInTheDocument())
    expect(screen.getByRole('option', { name: 'rt-ui' })).toBeInTheDocument()
  })
})

describe('ChatPage selection, races and stale turns', () => {
  const knightsResp = (list: unknown[]) => apiGet.mockImplementation((url: string) =>
    Promise.resolve(url === '/api/chat/knights' ? { knights: list } : taskStatus))

  it('preselects the only knight with that name when ns is missing', async () => {
    knightsResp([{ name: 'alice', namespace: 'team-a' }, { name: 'bob', namespace: 'team-a' }])
    render(<MemoryRouter initialEntries={['/chat?knight=alice']}><ChatPage /></MemoryRouter>)
    await waitFor(() => expect(screen.getByLabelText('Knight')).toHaveValue('team-a/alice'))
    await userEvent.type(await screen.findByLabelText('Message'), 'hi')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    expect(apiPost).toHaveBeenCalledWith('/api/chat/alice', { message: 'hi', namespace: 'team-a' }, expect.anything())
  })

  it('does not guess when several knights share the name', async () => {
    knightsResp([{ name: 'alice', namespace: 'a' }, { name: 'alice', namespace: 'b' }])
    render(<MemoryRouter initialEntries={['/chat?knight=alice']}><ChatPage /></MemoryRouter>)
    expect(await screen.findByRole('option', { name: 'Pick the namespace' })).toBeInTheDocument()
    expect(screen.getByLabelText('Knight')).toHaveValue('')
  })

  it('ignores a send that resolves after the knight was switched', async () => {
    let resolve!: (v: unknown) => void
    apiPost.mockReturnValueOnce(new Promise((r) => { resolve = r }))
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await userEvent.type(await screen.findByLabelText('Message'), 'hi')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    await userEvent.selectOptions(screen.getByLabelText('Knight'), 'rt-ui')
    await act(async () => { resolve({ taskId: 't9', runId: 'old-run', status: 'pending' }) })
    expect(screen.queryAllByTestId('chat-turn')).toHaveLength(0)
    expect(screen.queryByText('old-run')).not.toBeInTheDocument()
  })

  it('shows a stale notice and re-enables Send after two minutes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await user.type(await screen.findByLabelText('Message'), 'hi')
    await user.click(screen.getByRole('button', { name: /send/i }))
    await screen.findByRole('status')
    await user.type(screen.getByLabelText('Message'), 'again')
    expect(screen.getByRole('button', { name: /send/i })).toBeDisabled()
    expect(screen.queryByText(/Still waiting/)).not.toBeInTheDocument()
    await act(async () => { vi.advanceTimersByTime(STALE_TURN_MS + 1000) })
    expect(screen.getByText(/Still waiting/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /failed & lost/i })).toHaveAttribute('href', '/failed')
    expect(screen.getByRole('button', { name: /send/i })).toBeEnabled()
  })

  it('clears the stale timer when the turn finishes early', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<MemoryRouter initialEntries={['/chat?knight=galahad']}><ChatPage /></MemoryRouter>)
    await user.type(await screen.findByLabelText('Message'), 'hi')
    await user.click(screen.getByRole('button', { name: /send/i }))
    await screen.findByRole('status')
    const before = vi.getTimerCount()
    taskStatus = { taskId: 't1', status: 'succeeded', output: 'done' }
    await act(async () => { vi.advanceTimersByTime(5000) })
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
    expect(vi.getTimerCount()).toBeLessThan(before)
    await act(async () => { vi.advanceTimersByTime(STALE_TURN_MS + 1000) })
    expect(screen.queryByText(/Still waiting/)).not.toBeInTheDocument()
  })

  it('retries the knights fetch', async () => {
    apiGet.mockRejectedValueOnce(new Error('down'))
    render(<MemoryRouter initialEntries={['/chat']}><ChatPage /></MemoryRouter>)
    expect(await screen.findByText(/down/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('option', { name: 'galahad' })).toBeInTheDocument()
  })
})

describe('ChatPage behaviour details', () => {
  const open = (url = '/chat?knight=galahad') => render(<MemoryRouter initialEntries={[url]}><ChatPage /></MemoryRouter>)
  const sendBtn = () => screen.getByRole('button', { name: /send/i })
  const typeMsg = async (text: string) => { await userEvent.type(await screen.findByLabelText('Message'), text) }
  const form = () => screen.getByLabelText('Message').closest('form')!
  const taskGet = (byId: Record<string, unknown>, knights: unknown[] = [{ name: 'galahad' }, { name: 'rt-ui' }]) =>
    apiGet.mockImplementation((url: string) => {
      if (url === '/api/chat/knights') return Promise.resolve({ knights })
      const id = decodeURIComponent(url.replace('/api/chat/tasks/', ''))
      const v = byId[id]
      return v instanceof Error ? Promise.reject(v) : Promise.resolve(v ?? { taskId: id, status: 'pending' })
    })
  const taskCalls = () => apiGet.mock.calls.map((c) => c[0] as string).filter((u) => u.startsWith('/api/chat/tasks/'))

  it('trims the message and the model, omits an empty model, and clears the message after sending', async () => {
    open()
    await typeMsg('  hi there  ')
    await userEvent.type(screen.getByLabelText('Model'), '  opus  ')
    expect(screen.getByLabelText('Model')).toHaveValue('  opus  ')
    expect(screen.getByLabelText('Message')).toHaveAttribute('placeholder', 'Message galahad…')
    await userEvent.click(sendBtn())
    expect(apiPost).toHaveBeenCalledWith('/api/chat/galahad', { message: 'hi there', model: 'opus' }, expect.anything())
    await waitFor(() => expect(screen.getByLabelText('Message')).toHaveValue(''))
    expect(screen.getByText('hi there')).toBeInTheDocument()
  })

  it('omits the model when it is only whitespace', async () => {
    open()
    await typeMsg('hi')
    await userEvent.type(screen.getByLabelText('Model'), '   ')
    await userEvent.click(sendBtn())
    expect(apiPost).toHaveBeenCalledWith('/api/chat/galahad', { message: 'hi' }, expect.anything())
  })

  it('url-encodes the knight name in the send URL', async () => {
    taskGet({}, [{ name: 'a/b' }])
    open('/chat?knight=a%2Fb')
    await typeMsg('hi')
    await userEvent.click(sendBtn())
    expect(apiPost).toHaveBeenCalledWith('/api/chat/a%2Fb', { message: 'hi' }, expect.anything())
  })

  it('keeps Send disabled for a whitespace-only message and ignores a submit of it', async () => {
    open()
    await typeMsg('   ')
    expect(sendBtn()).toBeDisabled()
    fireEvent.submit(form())
    await act(async () => {})
    expect(apiPost).not.toHaveBeenCalled()
  })

  it('prevents the default form submission', async () => {
    open()
    await typeMsg('hi')
    expect(fireEvent.submit(form())).toBe(false)
    await act(async () => {})
  })

  it('disables Send and ignores a second submit while a send is in flight', async () => {
    let resolve!: (v: unknown) => void
    apiPost.mockReturnValueOnce(new Promise((r) => { resolve = r }))
    open()
    await typeMsg('hi')
    await userEvent.click(sendBtn())
    expect(sendBtn()).toBeDisabled()
    fireEvent.submit(form())
    await act(async () => {})
    expect(apiPost).toHaveBeenCalledTimes(1)
    await act(async () => { resolve({ taskId: 't1', status: 'pending' }) })
    expect(await screen.findByRole('status')).toBeInTheDocument()
  })

  it('clears an earlier send error when the next send starts', async () => {
    let resolve!: (v: unknown) => void
    apiPost.mockRejectedValueOnce(new Error('first failure'))
    apiPost.mockReturnValueOnce(new Promise((r) => { resolve = r }))
    open()
    await typeMsg('x')
    await userEvent.click(sendBtn())
    expect(await screen.findByRole('alert')).toHaveTextContent('first failure')
    await userEvent.click(sendBtn())
    expect(screen.queryByRole('alert')).toBeNull()
    await act(async () => { resolve({ taskId: 't1', status: 'pending' }) })
  })

  it('shows no error banner when nothing failed', async () => {
    open()
    await screen.findByLabelText('Message')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows a generic message when the send rejects with something that is not an Error', async () => {
    apiPost.mockRejectedValueOnce('nope')
    open()
    await typeMsg('x')
    await userEvent.click(sendBtn())
    expect(await screen.findByRole('alert')).toHaveTextContent('Send failed')
  })

  it('uses a new Idempotency-Key after a success, even for the same text', async () => {
    taskGet({ t1: { taskId: 't1', status: 'succeeded', output: 'one' } })
    open()
    await typeMsg('same')
    await userEvent.click(sendBtn())
    expect(await screen.findByText('one', {}, { timeout: 4000 })).toBeInTheDocument()
    await typeMsg('same')
    await userEvent.click(sendBtn())
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2))
    const keys = apiPost.mock.calls.map((c) => c[2].headers['Idempotency-Key'])
    expect(keys[1]).not.toBe(keys[0])
  })

  it('uses a new Idempotency-Key when the message changed after a retryable failure', async () => {
    apiPost.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 503 }))
    open()
    await typeMsg('a')
    await userEvent.click(sendBtn())
    expect(await screen.findByText(/boom/)).toBeInTheDocument()
    await typeMsg('b')
    await userEvent.click(sendBtn())
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2))
    const keys = apiPost.mock.calls.map((c) => c[2].headers['Idempotency-Key'])
    expect(keys[1]).not.toBe(keys[0])
  })

  it('uses a new Idempotency-Key after a client error (4xx) for the same text', async () => {
    apiPost.mockRejectedValueOnce(new ApiError(400, 'bad'))
    open()
    await typeMsg('a')
    await userEvent.click(sendBtn())
    expect(await screen.findByText(/bad/)).toBeInTheDocument()
    await userEvent.click(sendBtn())
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2))
    const keys = apiPost.mock.calls.map((c) => c[2].headers['Idempotency-Key'])
    expect(keys[1]).not.toBe(keys[0])
  })

  it('shows a turn as working when the send response carries no status', async () => {
    apiPost.mockResolvedValue({ taskId: 't1' })
    open()
    await typeMsg('hi')
    await userEvent.click(sendBtn())
    expect(await screen.findByRole('status')).toHaveTextContent('galahad is working')
  })

  it('moves the URL to the run the gateway returns, and keeps the current run when it returns none', async () => {
    apiPost.mockResolvedValueOnce({ taskId: 't1', runId: 'run-10', status: 'pending' })
    open('/chat?knight=galahad&run=run-9')
    await typeMsg('hi')
    await userEvent.click(sendBtn())
    expect(await screen.findByText('run-10')).toBeInTheDocument()
  })

  it('keeps the run in the URL when the response has no runId', async () => {
    apiPost.mockResolvedValueOnce({ taskId: 't1', status: 'pending' })
    open('/chat?knight=galahad&run=run-9')
    await typeMsg('hi')
    await userEvent.click(sendBtn())
    await screen.findByRole('status')
    expect(screen.getByText('run-9')).toBeInTheDocument()
  })

  it('does not poll a turn that has no task id', async () => {
    apiPost.mockResolvedValue({ status: 'pending' })
    open()
    await typeMsg('hi')
    await userEvent.click(sendBtn())
    await screen.findByRole('status')
    await new Promise((r) => setTimeout(r, 2500))
    expect(taskCalls()).toEqual([])
  }, 10000)

  it('polls the url-encoded task id and stops polling once the turn is final', async () => {
    apiPost.mockResolvedValue({ taskId: 'a/b c', runId: 'r', status: 'pending' })
    taskGet({ 'a/b c': { taskId: 'a/b c', status: 'succeeded', output: 'ok' } })
    open()
    await typeMsg('hi')
    await userEvent.click(sendBtn())
    expect(await screen.findByText('ok', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(taskCalls()[0]).toBe('/api/chat/tasks/a%2Fb%20c')
    const n = taskCalls().length
    await new Promise((r) => setTimeout(r, 3500))
    expect(taskCalls().length).toBe(n)
  }, 15000)

  it('applies a task update and a 404 only to the turn that task belongs to', async () => {
    apiPost.mockResolvedValueOnce({ taskId: 't1', runId: 'r', status: 'pending' })
    taskGet({ t1: { taskId: 't1', status: 'succeeded', output: 'first answer' } })
    open()
    await typeMsg('one')
    await userEvent.click(sendBtn())
    expect(await screen.findByText('first answer', {}, { timeout: 4000 })).toBeInTheDocument()
    apiPost.mockResolvedValueOnce({ taskId: 't2', runId: 'r', status: 'pending' })
    taskGet({ t2: { taskId: 't2', status: 'succeeded', output: 'second answer' } })
    await typeMsg('two')
    await userEvent.click(sendBtn())
    expect(await screen.findByText('second answer', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByText('first answer')).toBeInTheDocument()
    expect(screen.getAllByTestId('chat-turn')).toHaveLength(2)
  }, 20000)

  it('fails only the turn whose task is gone', async () => {
    apiPost.mockResolvedValueOnce({ taskId: 't1', runId: 'r', status: 'pending' })
    taskGet({ t1: { taskId: 't1', status: 'succeeded', output: 'first answer' } })
    open()
    await typeMsg('one')
    await userEvent.click(sendBtn())
    expect(await screen.findByText('first answer', {}, { timeout: 4000 })).toBeInTheDocument()
    apiPost.mockResolvedValueOnce({ taskId: 't2', runId: 'r', status: 'pending' })
    taskGet({ t2: new ApiError(404, 'gone') })
    await typeMsg('two')
    await userEvent.click(sendBtn())
    expect(await screen.findAllByText('Task not found on the gateway', {}, { timeout: 4000 })).toHaveLength(1)
    expect(screen.getByText('first answer')).toBeInTheDocument()
  }, 20000)

  it('shows a default text for a failed turn without an error and an empty answer for a success without output', async () => {
    apiPost.mockResolvedValueOnce({ taskId: 't1', runId: 'r', status: 'pending' })
    taskGet({ t1: { taskId: 't1', status: 'failed' } })
    open()
    await typeMsg('one')
    await userEvent.click(sendBtn())
    expect(await screen.findByText('Task failed', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.queryByText('Usage limit reached')).toBeNull()
  }, 10000)

  it('shows nothing for a succeeded turn without output', async () => {
    taskGet({ t1: { taskId: 't1', status: 'succeeded' } })
    open()
    await typeMsg('one')
    await userEvent.click(sendBtn())
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull(), { timeout: 4000 })
    const turn = screen.getByTestId('chat-turn')
    expect(turn).not.toHaveTextContent('Stryker')
    expect(turn.querySelectorAll('p')).toHaveLength(2)
    expect(turn.querySelectorAll('p')[1]).toHaveTextContent(/^$/)
  }, 10000)

  it('shows only the usage fields the reply has', async () => {
    taskGet({ t1: { taskId: 't1', status: 'succeeded', output: 'ok' } })
    open()
    await typeMsg('one')
    await userEvent.click(sendBtn())
    await screen.findByText('ok', {}, { timeout: 4000 })
    expect(screen.queryByText('—')).toBeNull()
    expect(screen.queryByText(/tool calls|turns?$/)).toBeNull()
  }, 10000)

  it('shows zero values and singular turn', async () => {
    taskGet({ t1: { taskId: 't1', status: 'succeeded', output: 'ok', cost: 0, turns: 1, toolCalls: 0, durationMs: 0 } })
    open()
    await typeMsg('one')
    await userEvent.click(sendBtn())
    await screen.findByText('ok', {}, { timeout: 4000 })
    expect(screen.getByText(/^\$0\.0+$/)).toBeInTheDocument()
    expect(screen.getByText('1 turn')).toBeInTheDocument()
    expect(screen.getByText('0 tool calls')).toBeInTheDocument()
    expect(screen.getByText('0ms')).toBeInTheDocument()
  }, 10000)

  it('shows the Run line and New conversation only with a run, and the continuing note only before any turn', async () => {
    const { unmount } = open('/chat?knight=galahad')
    await screen.findByLabelText('Message')
    expect(screen.queryByText(/^Run /)).toBeNull()
    expect(screen.queryByRole('button', { name: 'New conversation' })).toBeNull()
    expect(screen.queryByText(/Continuing run/)).toBeNull()
    unmount()
    open('/chat?knight=galahad&run=run-9')
    expect(await screen.findByText(/Continuing run/)).toHaveTextContent('Continuing run run-9; earlier turns are not shown here.')
    expect(screen.getByRole('button', { name: 'New conversation' })).toBeInTheDocument()
    await typeMsg('hi')
    await userEvent.click(sendBtn())
    await screen.findByRole('status')
    expect(screen.queryByText(/Continuing run/)).toBeNull()
  })

  it('New conversation clears the turns and the run, and starts a fresh run on the next send', async () => {
    open('/chat?knight=galahad&run=run-9')
    await typeMsg('hi')
    await userEvent.click(sendBtn())
    await screen.findByRole('status')
    await userEvent.click(screen.getByRole('button', { name: 'New conversation' }))
    expect(screen.queryAllByTestId('chat-turn')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'New conversation' })).toBeNull()
    expect(screen.getByLabelText('Knight')).toHaveValue('galahad')
    await typeMsg('again')
    await userEvent.click(sendBtn())
    expect(apiPost).toHaveBeenLastCalledWith('/api/chat/galahad', { message: 'again' }, expect.anything())
  })

  it('shows the placeholder option and the empty state before a knight is picked', async () => {
    open('/chat')
    expect(await screen.findByRole('option', { name: 'Select a knight…' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Pick the namespace' })).toBeNull()
    expect(screen.getByText('Pick a knight to start')).toBeInTheDocument()
  })

  it('shows the placeholder, not the namespace prompt, for a knight name that is not listed', async () => {
    open('/chat?knight=ghost')
    expect(await screen.findByRole('option', { name: 'Select a knight…' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Pick the namespace' })).toBeNull()
  })

  it('goes back to the empty state when the placeholder option is chosen', async () => {
    open('/chat?knight=galahad')
    await screen.findByLabelText('Message')
    await userEvent.selectOptions(screen.getByLabelText('Knight'), '')
    expect(screen.getByText('Pick a knight to start')).toBeInTheDocument()
    expect(screen.getByLabelText('Knight')).toHaveValue('')
  })

  it('selects the knight of the given namespace when several share the name', async () => {
    taskGet({}, [{ name: 'alice', namespace: 'a' }, { name: 'alice', namespace: 'b' }])
    open('/chat?knight=alice&ns=b')
    await screen.findByRole('option', { name: 'b/alice' })
    expect(screen.getByLabelText('Knight')).toHaveValue('b/alice')
    expect(screen.queryByRole('option', { name: 'Pick the namespace' })).toBeNull()
    await typeMsg('hi')
    await userEvent.click(sendBtn())
    expect(apiPost).toHaveBeenCalledWith('/api/chat/alice', { message: 'hi', namespace: 'b' }, expect.anything())
  })

  it('keeps a namespace that no listed knight has', async () => {
    taskGet({}, [{ name: 'alice', namespace: 'a' }])
    open('/chat?knight=ghost&ns=zzz')
    await screen.findByRole('option', { name: 'alice' })
    await typeMsg('hi')
    await userEvent.click(sendBtn())
    expect(apiPost).toHaveBeenCalledWith('/api/chat/ghost', { message: 'hi', namespace: 'zzz' }, expect.anything())
  })

  it('sends no namespace for a knight listed without one', async () => {
    open('/chat?knight=galahad')
    await screen.findByRole('option', { name: 'galahad' })
    await typeMsg('hi')
    await userEvent.click(sendBtn())
    expect(apiPost.mock.calls[0][1]).toEqual({ message: 'hi' })
  })

  it('puts a space between the knights error and the Retry button', async () => {
    apiGet.mockRejectedValueOnce(new Error('down'))
    open('/chat')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('down Retry')
  })

  it('drops the send error when another knight is picked', async () => {
    apiPost.mockRejectedValueOnce(new Error('first failure'))
    open('/chat?knight=galahad')
    await typeMsg('x')
    await userEvent.click(sendBtn())
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Knight'), 'rt-ui')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('opens the activity panel with the knight and run as hint and closes it again', async () => {
    open('/chat?knight=galahad')
    await typeMsg('x')
    await userEvent.click(sendBtn())
    await act(async () => {})
    await userEvent.click(await screen.findByRole('button', { name: /activity/i }))
    expect(JSON.parse(screen.getByTestId('activity').getAttribute('data-hint')!)).toEqual({ knight: 'galahad', runId: 'run-1' })
    await userEvent.click(screen.getByRole('button', { name: 'Close activity' }))
    expect(screen.queryByTestId('activity')).toBeNull()
  })

  it('closes the activity panel when another knight is picked', async () => {
    open('/chat?knight=galahad')
    await typeMsg('x')
    await userEvent.click(sendBtn())
    await act(async () => {})
    await userEvent.click(await screen.findByRole('button', { name: /activity/i }))
    expect(screen.getByTestId('activity')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Knight'), 'rt-ui')
    expect(screen.queryByTestId('activity')).toBeNull()
  })

  it('keeps Send disabled for a send in flight after a stale response of an earlier knight arrives', async () => {
    let rejectFirst!: (e: unknown) => void
    apiPost.mockReturnValueOnce(new Promise((_, j) => { rejectFirst = j }))
    apiPost.mockReturnValueOnce(new Promise(() => {}))
    open('/chat?knight=galahad')
    await typeMsg('one')
    await userEvent.click(sendBtn())
    await userEvent.selectOptions(screen.getByLabelText('Knight'), 'rt-ui')
    await typeMsg('two')
    await userEvent.click(sendBtn())
    expect(sendBtn()).toBeDisabled()
    await act(async () => { rejectFirst(new Error('late failure')) })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(sendBtn()).toBeDisabled()
  })

  it('drops the stale timers when the page is left', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const { unmount } = open('/chat?knight=galahad')
    await user.type(await screen.findByLabelText('Message'), 'hi')
    await user.click(sendBtn())
    await screen.findByRole('status')
    const before = vi.getTimerCount()
    const clear = vi.spyOn(globalThis, 'clearTimeout')
    unmount()
    expect(clear).toHaveBeenCalled()
    expect(vi.getTimerCount()).toBeLessThanOrEqual(before)
    clear.mockRestore()
  })

  it('drops the stale timers when another knight is picked', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    open('/chat?knight=galahad')
    await user.type(await screen.findByLabelText('Message'), 'hi')
    await user.click(sendBtn())
    await screen.findByRole('status')
    const before = vi.getTimerCount()
    await user.selectOptions(screen.getByLabelText('Knight'), 'rt-ui')
    expect(vi.getTimerCount()).toBeLessThan(before)
  })

  it('gives each pending turn one stale timer, not one per re-render', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    open('/chat?knight=galahad')
    await user.type(await screen.findByLabelText('Message'), 'hi')
    await user.click(sendBtn())
    await screen.findByRole('status')
    await act(async () => { vi.advanceTimersByTime(STALE_TURN_MS + 1000) })
    expect(screen.getByText(/Still waiting/)).toBeInTheDocument()
    // a second turn changes `turns`; the first turn's timer must not be set again
    await user.type(screen.getByLabelText('Message'), 'again')
    await user.click(sendBtn())
    await waitFor(() => expect(screen.getAllByTestId('chat-turn')).toHaveLength(2))
    const timersAfterSecond = vi.getTimerCount()
    taskStatus = { taskId: 't1', status: 'pending' }
    await act(async () => { vi.advanceTimersByTime(1000) })
    expect(vi.getTimerCount()).toBeLessThanOrEqual(timersAfterSecond)
    expect(screen.getAllByText(/Still waiting/)).toHaveLength(1)
  })
})

describe('parseKnightNames', () => {
  it('accepts arrays, wrapped lists and strings', () => {
    expect(parseKnights(['b', 'a'])).toEqual([{ name: 'a' }, { name: 'b' }])
    expect(parseKnights({ knights: [{ name: 'x' }, { name: 'x' }, {}] })).toEqual([{ name: 'x' }])
    expect(parseKnights(null)).toEqual([])
    expect(parseKnights([{ name: 'x', namespace: 'b' }, { name: 'x', namespace: 'a' }])).toEqual([
      { name: 'x', namespace: 'a' }, { name: 'x', namespace: 'b' },
    ])
  })
})
