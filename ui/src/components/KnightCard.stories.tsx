import type { Meta, StoryObj } from '@storybook/react'
import { KnightCard } from './KnightCard'
import type { Knight } from '../hooks/useFleet'
import { galahadCard, patsyCard } from '../test/fixtures/cards'

const meta: Meta<typeof KnightCard> = {
  title: 'Components/KnightCard',
  component: KnightCard,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof KnightCard>

const baseKnight: Knight = {
  name: 'galahad',
  domain: 'security',
  status: 'online',
  ready: true,
  restarts: 0,
  age: '3d 12h',
  image: 'ghcr.io/roundtable/knight:latest',
 
  labels: {},
}

export const OnlineReady: Story = {
  args: {
    knight: baseKnight,
  },
}

export const OfflineNotReady: Story = {
  args: {
    knight: { ...baseKnight, name: 'tristan', domain: 'infra', status: 'offline', ready: false, restarts: 3, age: '1h 20m' },
  },
}

export const Starting: Story = {
  args: {
    knight: { ...baseKnight, name: 'percival', domain: 'finance', status: 'starting', ready: false, restarts: 1, age: '2m' },
  },
}

export const BusyWithActivity: Story = {
  args: {
    knight: { ...baseKnight, name: 'gawain', domain: 'project', status: 'online' },
    activity: {
      recent: 5,
      lastActive: new Date().toISOString(),
      busy: true,
      sparkline: [0.2, 0.5, 0.8, 1.0, 0.6, 0.3, 0.9],
    },
  },
}

export const IdleWithActivity: Story = {
  args: {
    knight: { ...baseKnight, name: 'kay', domain: 'research' },
    activity: {
      recent: 0,
      lastActive: new Date(Date.now() - 3600000).toISOString(),
      busy: false,
      sparkline: [0.1, 0, 0, 0, 0, 0, 0],
    },
  },
}

export const HighRestarts: Story = {
  args: {
    knight: { ...baseKnight, name: 'agravain', domain: 'pentest', status: 'online', restarts: 12, age: '6h 45m' },
  },
}

export const WithPhaseBadge: Story = {
  args: {
    knight: { 
      ...baseKnight, 
      name: 'lancelot', 
      domain: 'career', 
      status: 'online', 
      phase: 'Ready',
      model: 'claude-sonnet-4-20250514',
      tasksCompleted: 42,
      totalCost: '$2.34'
    },
  },
}

export const SuspendedKnight: Story = {
  args: {
    knight: { 
      ...baseKnight, 
      name: 'patsy', 
      domain: 'vault', 
      status: 'offline', 
      ready: false,
      phase: 'Suspended',
      suspend: true,
      model: 'claude-sonnet-4-20250514'
    },
  },
}

export const SandboxRuntime: Story = {
  args: {
    knight: { 
      ...baseKnight, 
      name: 'coder-1', 
      domain: 'coding', 
      status: 'online',
      runtime: 'sandbox',
      model: 'claude-sonnet-4-20250514',
      tasksCompleted: 15,
      totalCost: '$0.87',
      concurrency: 3
    },
  },
}

export const WithPerformanceMetrics: Story = {
  args: {
    knight: { 
      ...baseKnight, 
      name: 'gawain', 
      domain: 'project', 
      status: 'online',
      phase: 'Ready',
      model: 'claude-sonnet-4-20250514',
      runtime: 'deployment',
      tasksCompleted: 128,
      tasksFailed: 5,
      totalCost: '$15.67',
      concurrency: 5,
      taskTimeoutSeconds: 600,
      skillsList: ['terraform', 'kubectl', 'aws-cli', 'gh']
    },
    activity: {
      recent: 8,
      lastActive: new Date().toISOString(),
      busy: true,
      sparkline: [0.3, 0.5, 0.7, 0.9, 1.0, 0.8, 0.6],
    },
  },
}

export const DegradedPhase: Story = {
  args: {
    knight: { 
      ...baseKnight, 
      name: 'tristan', 
      domain: 'infra', 
      status: 'online',
      ready: false,
      phase: 'Degraded',
      restarts: 8,
      model: 'claude-sonnet-4-20250514'
    },
  },
}

// Agent cards (#243)

export const WithAgentCard: Story = {
  args: {
    knight: { ...baseKnight, phase: 'Ready', model: 'claude-sonnet-4-20250514', concurrency: 3 },
    card: galahadCard,
  },
}

export const SuspendedWithAgentCard: Story = {
  args: {
    knight: { ...baseKnight, name: 'patsy', domain: 'vault', status: 'scaled-to-zero', ready: false, phase: 'Suspended' },
    card: patsyCard,
  },
}

export const ScaledToZeroNotLive: Story = {
  args: {
    knight: { ...baseKnight, status: 'scaled-to-zero', ready: false },
    card: { ...galahadCard, live: false, stats: null },
  },
}

export const WithoutAgentCard: Story = {
  args: {
    knight: { ...baseKnight, phase: 'Ready' },
  },
}

export const NarrowAllBadges: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 280 }}>
        <Story />
      </div>
    ),
  ],
  args: {
    showTable: true,
    knight: {
      ...baseKnight,
      name: 'sir-lancelot-of-the-very-long-name',
      table: 'platform-engineering-table',
      status: 'online',
      phase: 'Degraded',
      runtime: 'sandbox',
      isolation: { state: 'isolated', hostnameRulesEnforced: true },
      model: 'claude-sonnet-4-20250514',
    },
    card: galahadCard,
  },
}

/** Success rate per day for the last week; days without data break the line. */
export const WithSuccessTrend: Story = {
  args: { knight: baseKnight, successTrend: [null, null, 0.75, 1, 0.5, null, 1] },
}

/** Usage is available but the knight finished no task this week. */
export const NoFinishedTasks: Story = {
  args: { knight: baseKnight, successTrend: [null, null, null, null, null, null, null] },
}
