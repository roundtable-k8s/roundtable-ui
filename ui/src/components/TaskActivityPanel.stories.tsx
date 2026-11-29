import { useMemo } from 'react'
import type { Meta, StoryObj } from '@storybook/react'
import { TaskActivityPanel } from './TaskActivityPanel'
import { WebSocketContext, type NatsEvent, type WebSocketState, type TopicListener } from '../hooks/useWebSocket'
import { stubFetch } from '../test/storyFetch'

const meta: Meta<typeof TaskActivityPanel> = {
  title: 'Components/TaskActivityPanel',
  component: TaskActivityPanel,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: { taskId: 'task-1', onClose: () => {} },
}
export default meta
type Story = StoryObj<typeof TaskActivityPanel>

const T = 'task-1'
const ev = (seq: number, type: string, extra: Record<string, unknown> = {}) => ({
  v: 1, type, seq, taskId: T, knight: 'galahad', pod: 'galahad-7f9c-aaaaa', runId: 'run-9', chainName: 'pr-pipeline', stepName: 'implement',
  model: 'claude-opus-4', ts: `2026-11-24T10:00:${String(seq).padStart(2, '0')}.000Z`, ...extra,
})

/**
 * Stand-in for the app's WebSocket connection: answers an activity subscription with
 * `messages` (backlog, events, gaps) and never touches the network.
 */
function FakeSocket({ connected = true, messages, events = [], children }: {
  connected?: boolean
  messages: unknown[]
  events?: NatsEvent[]
  children: React.ReactNode
}) {
  const value = useMemo(() => {
    const noop = () => {}
    return {
      events, connected, error: null, historyError: null, clearEvents: noop,
      subscribeTopic: (_topic: string, fn: TopicListener) => {
        const id = setTimeout(() => messages.forEach((m) => fn(m, m as Record<string, unknown>)), 0)
        return () => clearTimeout(id)
      },
      send: () => true,
    } as unknown as WebSocketState
  }, [connected, messages, events])
  return <WebSocketContext.Provider value={value}>{children}</WebSocketContext.Provider>
}

const withSocket = (props: Omit<React.ComponentProps<typeof FakeSocket>, 'children'>) =>
  (Story: React.ComponentType) => <FakeSocket {...props}><Story /></FakeSocket>

const liveEvents = [
  ev(1, 'task.started', { slot: 1, concurrency: 2 }),
  ev(2, 'assistant.message', { preview: 'Reading the failing test before changing anything.' }),
  ev(3, 'tool.started', { tool: 'Bash', toolCallId: 'c1', argsSummary: 'go test ./...' }),
  ev(4, 'tool.finished', { tool: 'Bash', toolCallId: 'c1', durationMs: 4200, outputPreview: 'ok  github.com/roundtable/api 1.2s' }),
  ev(5, 'tool.started', { tool: 'Edit', toolCallId: 'c2', argsSummary: 'src/parser.ts' }),
  ev(6, 'tool.finished', { tool: 'Edit', toolCallId: 'c2', durationMs: 20, isError: true, outputPreview: 'old_string not found in file' }),
  ev(7, 'tool.started', { tool: 'Read', toolCallId: 'c3', argsSummary: 'README.md' }),
]

export const Live: Story = {
  decorators: [withSocket({ messages: [{ op: 'backlog', taskId: T, events: liveEvents, truncated: 0, finished: false }] })],
}

export const WithHintOnly: Story = {
  args: { hint: { knight: 'galahad', pod: 'galahad-7f9c-aaaaa', model: 'claude-opus-4', costUsd: 0.31 }, extra: <p className="mt-2 text-xs text-gray-400">Running for 2 minutes</p> },
  decorators: [withSocket({ messages: [{ op: 'backlog', taskId: T, events: [], truncated: 0, finished: false }] })],
}

export const FinishedWithResult: Story = {
  decorators: [
    stubFetch({ '/api/fleet/galahad': { json: { podName: 'galahad-7f9c-aaaaa' } } }),
    withSocket({
      messages: [{ op: 'backlog', taskId: T, finished: true, truncated: 0, events: [...liveEvents.slice(0, 4), ev(8, 'task.finished', { success: true, durationMs: 93000, costUsd: 0.42 })] }],
      events: [{ type: 'result', subject: `roundtable.results.${T}`, timestamp: '2026-11-24T10:01:33.000Z', data: { success: true, result: 'Opened PR #123 with the fix.' } }],
    }),
  ],
}

export const FinishedPodGone: Story = {
  decorators: [
    stubFetch({ '/api/fleet/galahad': { json: { podName: 'galahad-7f9c-zzzzz' } } }),
    withSocket({
      messages: [{ op: 'backlog', taskId: T, finished: true, truncated: 0, events: [ev(1, 'task.started'), ev(2, 'task.finished', { success: false, errorClass: 'timeout', durationMs: 600000 })] }],
    }),
  ],
}

export const TruncatedWithGap: Story = {
  decorators: [withSocket({
    messages: [
      { op: 'backlog', taskId: T, truncated: 120, finished: false, events: liveEvents.slice(0, 3) },
      { op: 'gap', taskId: T, fromSeq: 4, toSeq: 9, count: 6 },
      { op: 'event', taskId: T, event: ev(10, 'tool.started', { tool: 'Bash', toolCallId: 'c9', argsSummary: 'x'.repeat(600), truncated: true }) },
    ],
  })],
}

export const LongOutput: Story = {
  decorators: [withSocket({
    messages: [{
      op: 'backlog', taskId: T, truncated: 0, finished: false,
      events: [
        ev(1, 'task.started'),
        ev(2, 'assistant.message', { preview: 'A long assistant message with no break opportunities: ' + 'verylongword'.repeat(40) }),
        ...Array.from({ length: 40 }, (_, i) => ev(3 + i, 'tool.finished', { tool: `tool-${i}`, toolCallId: `t${i}`, durationMs: 100 * i, outputPreview: 'line of output\n'.repeat(30) })),
      ],
    }],
  })],
}

export const StreamError: Story = {
  decorators: [withSocket({ messages: [{ op: 'error', taskId: T, error: 'task not found in the activity ring' }] })],
}

export const Loading: Story = { decorators: [withSocket({ messages: [] })] }

export const Disconnected: Story = { decorators: [withSocket({ messages: [], connected: false })] }
