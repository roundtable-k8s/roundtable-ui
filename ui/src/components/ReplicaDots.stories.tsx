import type { Meta, StoryObj } from '@storybook/react'
import { ReplicaDots } from './ReplicaDots'
import type { Knight, KnightPod, KnightScaling } from '../hooks/useFleet'

const base: Knight = {
  name: 'galahad', domain: 'dev', status: 'online', ready: true, restarts: 0, age: '3d',
  image: 'ghcr.io/roundtable/knight:latest', labels: {},
}

const pod = (n: number, extra: Partial<KnightPod> = {}): KnightPod => ({
  name: `galahad-7c9f8d-${n}`, phase: 'Running', ready: true, draining: false, restarts: 0, age: '3d', ...extra,
})

const scaling = (extra: Partial<KnightScaling> = {}): KnightScaling => ({
  autoscaled: true, minReplicas: 0, maxReplicas: 3, currentReplicas: 1, readyReplicas: 1, ...extra,
})

const meta: Meta<typeof ReplicaDots> = {
  title: 'Components/ReplicaDots',
  component: ReplicaDots,
  tags: ['autodocs'],
}
export default meta

type Story = StoryObj<typeof ReplicaDots>

/** One ready replica of an autoscaled knight (max 3). */
export const OneReady: Story = {
  args: { knight: { ...base, pods: [pod(1)], scaling: scaling() } },
}

/** Ready, starting and draining replicas together. */
export const Mixed: Story = {
  args: {
    knight: {
      ...base,
      pods: [pod(1), pod(2, { ready: false, phase: 'Pending' }), pod(3, { draining: true })],
      scaling: scaling({ currentReplicas: 3, readyReplicas: 1 }),
    },
  },
}

/** Parked: no pods and status scaled-to-zero. */
export const ScaledToZero: Story = {
  args: { knight: { ...base, status: 'scaled-to-zero', pods: [], scaling: scaling({ currentReplicas: 0, readyReplicas: 0 }) } },
}

/** A plain (not autoscaled) knight with one pod and no scaling block. */
export const NoScaling: Story = {
  args: { knight: { ...base, pods: [pod(1)] } },
}

/** No pods and no scaling data: renders nothing. */
export const Empty: Story = {
  parameters: { rules: { skip: ['visible-content'], reason: 'ReplicaDots renders nothing when there are no replicas.' } },
  args: { knight: base },
}

/** Stress: many replicas. */
export const ManyReplicas: Story = {
  args: {
    knight: {
      ...base,
      pods: Array.from({ length: 20 }, (_, i) => pod(i + 1, i % 5 === 4 ? { ready: false } : i % 7 === 6 ? { draining: true } : {})),
      scaling: scaling({ maxReplicas: 24, currentReplicas: 20, readyReplicas: 15 }),
    },
  },
}
