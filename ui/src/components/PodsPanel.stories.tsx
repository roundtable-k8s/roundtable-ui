import type { Meta, StoryObj } from '@storybook/react'
import { PodsPanel } from './PodsPanel'
import type { Knight, KnightPod } from '../hooks/useFleet'

const meta: Meta<typeof PodsPanel> = {
  title: 'Components/PodsPanel',
  component: PodsPanel,
  tags: ['autodocs'],
  decorators: [(Story) => <div className="max-w-xl"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof PodsPanel>

const knight: Knight = {
  name: 'galahad', domain: 'security', status: 'online', ready: true, restarts: 0, age: '3d 12h',
  image: 'ghcr.io/roundtable/knight:latest', labels: {},
}
const pod = (over: Partial<KnightPod>): KnightPod => ({
  name: 'galahad-7f9c-aaaaa', node: 'worker-1', phase: 'Running', ready: true, restarts: 0, age: '3d', draining: false,
  createdAt: '2026-11-17T10:00:00Z', cpu: '150m', cpuRequest: '100m', cpuLimit: '500m', memory: '256Mi', memoryRequest: '256Mi', memoryLimit: '512Mi', ...over,
})
const scaling = { autoscaled: true, minReplicas: 1, maxReplicas: 4, desiredReplicas: 2, currentReplicas: 2, readyReplicas: 1, lastScaleTime: '2026-11-20T09:00:00Z' }

export const Default: Story = {
  args: { knight: { ...knight, scaling, pods: [pod({}), pod({ name: 'galahad-7f9c-bbbbb', ready: false, phase: 'Pending', cpu: undefined, memory: undefined, cpuLimit: undefined, memoryLimit: undefined })] } },
}

export const Stressed: Story = {
  args: { knight: { ...knight, pods: [
    pod({ name: 'galahad-oom', cpu: '480m', memory: '500Mi', restarts: 9, lastTerminationReason: 'OOMKilled' }),
    pod({ name: 'galahad-draining', draining: true, cpu: '380m', memory: '400Mi' }),
  ] } },
}

export const MetricsUnavailable: Story = {
  args: { knight: { ...knight, pods: [pod({ cpu: undefined, memory: undefined, cpuLimit: undefined, memoryLimit: undefined })] } },
}

export const ScaledToZero: Story = {
  args: { knight: { ...knight, status: 'scaled-to-zero', ready: false, scaling: { ...scaling, desiredReplicas: 0, currentReplicas: 0, readyReplicas: 0, lastScaleTime: undefined }, pods: [] } },
}

export const NoPods: Story = { args: { knight } }

export const LongNamesNarrow: Story = {
  args: { knight: { ...knight, pods: [pod({ name: 'galahad-a-very-long-pod-name-that-must-be-truncated-7f9c-aaaaa', node: 'ip-10-0-123-456.eu-central-1.compute.internal' })] } },
  decorators: [(Story) => <div className="max-w-sm"><Story /></div>],
}
