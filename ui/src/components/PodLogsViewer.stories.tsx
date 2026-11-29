import type { Meta, StoryObj } from '@storybook/react'
import { PodLogsViewer } from './PodLogsViewer'
import { stubFetch } from '../test/storyFetch'
import type { KnightPodsResponse } from '../lib/podLogs'

const meta: Meta<typeof PodLogsViewer> = {
  title: 'Components/PodLogsViewer',
  component: PodLogsViewer,
  tags: ['autodocs'],
  args: { knightName: 'galahad' },
  decorators: [(Story) => <div className="max-w-2xl"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof PodLogsViewer>

const pods: KnightPodsResponse = {
  default: 'galahad-7f9c-aaaaa',
  pods: [
    { name: 'galahad-7f9c-aaaaa', phase: 'Running', ready: true, restarts: 0, lastActivity: '2026-11-20T10:00:00Z', containers: [{ name: 'knight', ready: true, restartCount: 0, hasPrevious: false }, { name: 'sidecar', ready: true, restartCount: 0, hasPrevious: false }] },
    { name: 'galahad-7f9c-bbbbb', phase: 'Running', ready: false, restarts: 4, containers: [{ name: 'knight', ready: false, restartCount: 4, hasPrevious: true }] },
  ],
}
const podsRoute = { json: pods }

const logs = [
  '2026-11-20T10:00:01Z task received id=task-1',
  '2026-11-20T10:00:02Z starting session',
  '2026-11-20T10:00:09Z task finished ok',
].join('\n')

export const SinglePod: Story = {
  decorators: [stubFetch({ '/api/fleet/galahad/pods': podsRoute, '/api/fleet/galahad/logs': { text: logs } })],
}

export const LongLines: Story = {
  decorators: [stubFetch({
    '/api/fleet/galahad/pods': podsRoute,
    '/api/fleet/galahad/logs': { text: Array.from({ length: 400 }, (_, i) => `2026-11-20T10:00:${String(i % 60).padStart(2, '0')}Z line ${i} ${'very-long-token-'.repeat(12)}`).join('\n') },
  })],
}

export const EmptyLogs: Story = {
  decorators: [stubFetch({ '/api/fleet/galahad/pods': podsRoute, '/api/fleet/galahad/logs': { text: '' } })],
}

export const LogsError: Story = {
  decorators: [stubFetch({ '/api/fleet/galahad/pods': podsRoute, '/api/fleet/galahad/logs': { status: 500, body: 'previous terminated container not found' } })],
}

export const LoadingLogs: Story = {
  decorators: [stubFetch({ '/api/fleet/galahad/pods': podsRoute, '/api/fleet/galahad/logs': 'pending' })],
}

export const NoPods: Story = {
  decorators: [stubFetch({ '/api/fleet/galahad/pods': { json: { pods: [] } } })],
}

export const PodsError: Story = {
  decorators: [stubFetch({ '/api/fleet/galahad/pods': { status: 502, body: 'cannot list pods' } })],
}
