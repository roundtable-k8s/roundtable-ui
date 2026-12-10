import type { Decorator } from '@storybook/react'
import type { Knight, KnightCondition } from '../../hooks/useFleet'
import type { KnightSessionStats, SessionEntry } from '../../hooks/useKnightSession'

/** Fixed clock for relative ages in knight drawer section stories: 2026-03-01 12:00 UTC. */
export const NOW = Date.parse('2026-03-01T12:00:00Z')

/** Wraps a story in a box as wide as the knight drawer. */
export const drawerWidth: Decorator = (Story) => (
  <div className="max-w-md p-4">
    <Story />
  </div>
)

/** Wraps a story in a narrow (phone-sized) box. */
export const narrowWidth: Decorator = (Story) => (
  <div className="w-[280px] p-2 border border-dashed border-roundtable-steel/50">
    <Story />
  </div>
)

export const LONG_MODEL = 'us.anthropic.claude-sonnet-4-20250514-v1:0-with-a-very-long-inference-profile-suffix'
export const LONG_NAME = 'knight-with-an-unusually-long-name-that-goes-on-and-on-and-on'

export const baseKnight: Knight = {
  name: 'galahad',
  namespace: 'roundtable',
  domain: 'security',
  status: 'online',
  ready: true,
  restarts: 0,
  age: '84h0m0s',
  image: 'ghcr.io/roundtable/knight:latest',
  labels: {},
  pods: [],
}

export const fullKnight: Knight = {
  ...baseKnight,
  phase: 'Ready',
  model: 'claude-sonnet-4-20250514',
  runtime: 'deployment',
  suspend: false,
  tasksCompleted: 156,
  tasksFailed: 3,
  totalCost: '24.56',
  concurrency: 5,
  taskTimeoutSeconds: 600,
}

export const conditions: KnightCondition[] = [
  { type: 'Available', status: 'True', reason: 'MinimumReplicasAvailable' },
  { type: 'Ready', status: 'True', reason: 'AllChecksPassed' },
  { type: 'WorkspaceSnapshots', status: 'False', reason: 'SnapshotClassMissing', message: 'no VolumeSnapshotClass' },
  { type: 'Isolated', status: 'Unknown', message: 'waiting for the RuntimeClass' },
]

export const sessionStats: NonNullable<KnightSessionStats['session']> = {
  sessionId: 'sess-0001',
  userMessages: 12,
  assistantMessages: 14,
  toolCalls: 37,
  totalMessages: 26,
  tokens: { input: 182_340, output: 24_118, total: 206_458 },
  cost: 1.4823,
}

export const runtimeStats: NonNullable<KnightSessionStats['runtime']> = {
  uptime: 3 * 3600 + 12 * 60,
  activeTasks: 1,
  model: 'claude-sonnet-4-20250514',
}

export const recentEntries: SessionEntry[] = [
  { id: 'e1', parentId: null, type: 'message', role: 'user', timestamp: '2026-03-01T11:58:00Z', text: 'Triage CVE-2026-1234 against the fleet images.' },
  { id: 'e2', parentId: 'e1', type: 'tool_call', toolName: 'trivy', timestamp: '2026-03-01T11:58:05Z', input: 'trivy image ghcr.io/roundtable/knight:latest' },
  { id: 'e3', parentId: 'e2', type: 'tool_result', toolName: 'trivy', timestamp: '2026-03-01T11:58:40Z', output: '2 HIGH, 0 CRITICAL' },
  { id: 'e4', parentId: 'e3', type: 'message', role: 'assistant', timestamp: '2026-03-01T11:59:00Z', text: 'Two images carry the vulnerable package; neither exposes the affected endpoint.', cost: 0.0213, tokens: { input: 4200, output: 310 } },
]
