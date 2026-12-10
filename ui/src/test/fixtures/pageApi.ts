/**
 * Shared fixture fleet and stubbed API routes for page stories (#739).
 *
 * Every page story renders against the same fleet: knights across two
 * RoundTables (`personal`, `work`), chains in every phase, a failed task and
 * a long knight name, all timed against the fixed clock `PAGE_NOW`.
 * `pageRoutes(state)` answers every endpoint the page stories request in one
 * of four states; later parts extend `loadedRoutes` with their endpoints.
 */
import type { Knight } from '../../hooks/useFleet'
import type { Mission } from '../../hooks/useMissions'
import type { DeadLetter } from '../../lib/deadLetters'
import type { RunningTask } from '../../lib/running'
import type { Schedule } from '../../lib/schedules'
import type { Chain, ChainRunGroup, ChainStep, RoundTable } from '../../lib/types'
import type { ScheduleRun } from '../../lib/schedules'
import type { Trigger } from '../../lib/triggers'
import type { KnightQueueHistory } from '../../lib/queues'
import type { GatewayRun } from '../../lib/runs'
import type { StubReply, StubRoutes } from '../storyFetch'
import { galahadCard, patsyCard } from './cards'
import { fanOutChain, prPipelineChain, slimChain } from './chains'
export { LONG_NAME } from './knightDrawer'
import { baseKnight, fullKnight, LONG_NAME, runtimeStats, sessionStats } from './knightDrawer'

/** Fixed "now" of every page story: 2026-11-27 09:00 UTC, so relative times never change. */
export const PAGE_NOW = Date.parse('2026-11-27T09:00:00Z')

/** RFC 3339 time `seconds` before PAGE_NOW. */
export const ago = (seconds: number) => new Date(PAGE_NOW - seconds * 1000).toISOString()

/** The four states a page story can show. */
export type PageState = 'loaded' | 'empty' | 'loading' | 'error'

export const TABLES = ['personal', 'work'] as const

export const pageRoundTables: RoundTable[] = [
  {
    name: 'personal', namespace: 'roundtable', phase: 'Ready', knightsReady: 2, knightsTotal: 3, natsPrefix: 'fleet-a',
    costBudgetUSD: '50.00', totalCost: '12.34', activeMissions: 1, totalTasksCompleted: 312,
    plannerKnight: 'galahad', plannerEnabled: true, suspend: false, ephemeral: false, knightsScaledToZero: 1, knightsSuspended: 1, knightsNotReady: 1,
    policies: { costBudgetUSD: '50.00', maxConcurrentPlanTasks: 2, maxMissions: 3 },
  },
  {
    name: 'work', namespace: 'roundtable-work', phase: 'Degraded', knightsReady: 1, knightsTotal: 2, natsPrefix: 'fleet-b',
    costBudgetUSD: '100.00', totalCost: '87.10', activeMissions: 0, totalTasksCompleted: 1045,
    plannerKnight: 'lancelot', plannerEnabled: false, suspend: false, ephemeral: false, knightsScaledToZero: 0, knightsSuspended: 0, knightsNotReady: 1,
  },
]

/** What `/api/fleet` always sends for a Knight CR (#789): counters, scaling and isolation. */
const crFields = (replicas: number, ready: number) => ({
  createdAt: ago(3 * 86400), suspend: false, tasksCompleted: 0, tasksFailed: 0,
  scaling: { autoscaled: false, minReplicas: 1, maxReplicas: 1, currentReplicas: replicas, readyReplicas: ready },
  isolation: {
    state: 'unknown' as const, hostnameRulesEnforced: false,
    egress: { allowedHosts: [], allowedHostEntries: [], allowedPorts: [], allowedServices: [], source: 'default' as const },
  },
})

export const pageKnights: Knight[] = [
  { ...fullKnight, ...crFields(1, 1), tasksCompleted: fullKnight.tasksCompleted, tasksFailed: fullKnight.tasksFailed, age: '84h0m0s', table: 'personal', natsPrefix: 'fleet-a', startedAt: ago(3 * 86400) },
  { ...baseKnight, ...crFields(0, 0), name: 'patsy', domain: 'vault', table: 'personal', status: 'scaled-to-zero', labels: null, image: '', ready: false, phase: 'Suspended', suspend: true, model: 'claude-haiku-4', natsPrefix: 'fleet-a' },
  { ...baseKnight, ...crFields(1, 0), name: LONG_NAME, domain: 'research', table: 'personal', status: 'starting', labels: null, image: '', ready: false, phase: 'Provisioning', restarts: 4, natsPrefix: 'fleet-a' },
  { ...fullKnight, ...crFields(1, 1), createdAt: ago(50 * 86400), age: '1200h0m0s', name: 'lancelot', domain: 'review', table: 'work', tasksCompleted: 980, tasksFailed: 21, totalCost: '61.02', natsPrefix: 'fleet-b' },
  { ...baseKnight, ...crFields(1, 0), name: 'tristan', domain: 'infra', table: 'work', status: 'offline', labels: null, image: '', ready: false, phase: 'Degraded', restarts: 12, natsPrefix: 'fleet-b' },
]

export const pageCards = [galahadCard, patsyCard]

const step = (name: string, knight: string, phase: string, start: number | null, end: number | null, extra: Partial<ChainStep> = {}): ChainStep => ({
  name, knight, domain: 'dev', phase, startTime: start === null ? null : ago(start), completionTime: end === null ? null : ago(end),
  result: null, dependsOn: null, retryCount: 0, ...extra,
})

/** Chains in every phase, across both tables; built lazily so the fixed clock applies. */
export function pageChains(): Chain[] {
  return [
    { ...fanOutChain(), table: 'personal', costUSD: '0.84' },
    { ...prPipelineChain(), table: 'work', costUSD: '3.20' },
    {
      name: 'nightly-security-brief', namespace: 'roundtable', table: 'personal', phase: 'Succeeded', currentStep: '',
      startTime: ago(5 * 3600), completionTime: ago(5 * 3600 - 420), costUSD: '0.42', runsCompleted: 30, runsFailed: 1,
      steps: [step('scan', 'galahad', 'Succeeded', 5 * 3600, 5 * 3600 - 300), step('brief', 'patsy', 'Succeeded', 5 * 3600 - 300, 5 * 3600 - 420)],
    },
    {
      name: 'deploy-roundtable-ui', namespace: 'roundtable-work', table: 'work', phase: 'Failed', currentStep: 'rollout',
      startTime: ago(2 * 3600), completionTime: ago(2 * 3600 - 900), costUSD: '1.10',
      steps: [step('build', 'tristan', 'Succeeded', 7200, 6900), step('rollout', 'tristan', 'Failed', 6900, 6300, { error: 'rollout timed out after 600s' })],
    },
    {
      name: 'weekly-dependency-audit', namespace: 'roundtable', table: 'personal', phase: 'Pending', currentStep: '',
      startTime: null, completionTime: null, schedule: '0 6 * * 1', nextScheduledAt: ago(-3 * 86400),
      steps: [step('audit', 'galahad', 'Pending', null, null)],
    },
    {
      name: 'research-digest', namespace: 'roundtable', table: 'personal', phase: 'Suspended', currentStep: '', suspend: true,
      startTime: null, completionTime: null, steps: [step('digest', LONG_NAME, 'Pending', null, null)],
    },
  ]
}

/** `GET /api/chains` as the API answers it: slim items and the matching-chain count in X-Total-Count. */
export function chainListReply(chains: Chain[], total = chains.length): StubReply {
  return { json: chains.map(slimChain), headers: { 'X-Total-Count': String(total) } }
}

export function pageRunning(): RunningTask[] {
  return [
    { taskId: 'task-run-1', table: 'personal', knight: 'galahad', pod: 'galahad-7f9c-aaaaa', slot: 1, concurrency: 3, runId: 'run-9', chainName: 'doc-sweep', stepName: 'review-each', model: 'claude-sonnet-4-20250514', status: 'running', startedAt: ago(65), lastHeartbeat: ago(4), lastEventAt: ago(4), seq: 12, source: 'activity', turns: 7 },
    { taskId: 'task-run-2', table: 'work', knight: 'lancelot', pod: 'lancelot-2b1d-bbbbb', slot: 2, concurrency: 5, chainName: 'pr-pipeline', stepName: 'implement', model: 'claude-opus-4', status: 'stale', startedAt: ago(1500), lastHeartbeat: ago(240), lastEventAt: ago(240), seq: 40, source: 'activity', turns: 31 },
    { taskId: 'task-run-4', table: 'work', knight: 'lancelot', pod: 'lancelot-2b1d-bbbbb', status: 'lost', reason: 'max_deliveries', startedAt: ago(5400), lastHeartbeat: ago(5000), lastEventAt: ago(5000), seq: 3, source: 'activity' },
    { taskId: 'task-run-3', table: 'work', knight: 'tristan', pod: 'tristan-0a1b-ccccc', status: 'lost', reason: 'pod_gone', startedAt: ago(3600), lastHeartbeat: ago(1800), lastEventAt: ago(1800), seq: 5, source: 'introspect' },
  ]
}

/** `GET /api/running` as the API answers it: the tasks plus count, clock and heartbeat settings. */
export function runningReply(tasks: RunningTask[]) {
  return { tasks, count: tasks.length, generatedAt: new Date(PAGE_NOW).toISOString(), heartbeatIntervalMs: 10000, staleAfterMs: 30000 }
}

export function pageDeadLetters(): DeadLetter[] {
  return [
    { taskId: 'task-failed-1', table: 'work', knight: 'tristan', state: 'open', reason: 'failed', error: 'rollout timed out after 600s', attempt: 2, chainName: 'deploy-roundtable-ui', stepName: 'rollout', deadLetteredAt: ago(6300), updatedAt: ago(6300), task: { task: 'Roll out roundtable-ui v1.42 to the work cluster.' } },
  ] as DeadLetter[]
}

export function pageSchedules(): Schedule[] {
  // The gateway always sends the concurrency policy and a description (OpenAPI ScheduleView, #799).
  const gateway = (s: Schedule): Schedule => ({ description: s.cron, concurrency: { policy: 'Allow', maxActive: 0 }, ...s })
  return ([
    { name: 'nightly-security-brief', namespace: 'roundtable', table: 'personal', cron: '0 4 * * *', timeZone: 'UTC', description: 'At 04:00 every day', target: { kind: 'chain', summary: 'chain nightly-security-brief', chain: 'nightly-security-brief' }, suspended: false, nextRunAt: ago(-19 * 3600), lastRunAt: ago(5 * 3600), lastResult: { time: ago(5 * 3600), outcome: 'succeeded', run: 'nightly-security-brief-x7k2' }, managedBy: 'git' },
    { name: 'deploy-roundtable-ui', namespace: 'roundtable-work', table: 'work', cron: '0 7 * * *', timeZone: 'Europe/London', description: 'At 07:00 every day', target: { kind: 'chain', summary: 'chain deploy-roundtable-ui', chain: 'deploy-roundtable-ui' }, suspended: false, nextRunAt: ago(-22 * 3600), lastRunAt: ago(2 * 3600), lastResult: { time: ago(2 * 3600), outcome: 'failed', run: 'deploy-roundtable-ui-p9q1' }, managedBy: 'api' },
    { name: 'research-digest', namespace: 'roundtable', table: 'personal', cron: '30 8 * * 1-5', timeZone: 'UTC', target: { kind: 'knight', summary: `knight ${LONG_NAME}`, knight: LONG_NAME }, suspended: true, suspendedBy: 'spec', managedBy: 'other' },
    { name: 'weekly-dependency-audit', namespace: 'roundtable', table: 'personal', cron: '0 6 * * 1', timeZone: 'UTC', description: 'At 06:00 on Monday', target: { kind: 'chain', summary: 'chain weekly-dependency-audit', chain: 'weekly-dependency-audit' }, suspended: false, nextRunAt: ago(-3 * 86400), lastRunAt: ago(4 * 86400), lastResult: { time: ago(4 * 86400), outcome: 'lost' }, managedBy: 'git' },
    { name: 'stale-branch-sweep', namespace: 'roundtable', table: 'personal', cron: '0 3 * * *', timeZone: 'UTC', description: 'At 03:00 every day', target: { kind: 'knight', summary: 'knight galahad', knight: 'galahad' }, suspended: false, nextRunAt: ago(-18 * 3600), lastRunAt: ago(6 * 3600), lastResult: { time: ago(6 * 3600), outcome: 'skipped', skipReason: 'Forbid: a run was still active' }, managedBy: 'git' },
  ] as Schedule[]).map(gateway)
}

export function pageMissions(): Mission[] {
  return [
    {
      name: 'harden-ingress', namespace: 'roundtable', table: 'personal', phase: 'Active', objective: 'Audit and tighten the ingress rules of every public service.',
      startedAt: ago(7200), expiresAt: ago(-79200), knights: ['galahad', 'patsy'], chains: ['doc-sweep'], costBudgetUSD: '10.00', totalCost: '2.31',
      ttlSeconds: 86400, timeoutSeconds: 3600, roundTableRef: 'personal', metaMission: false, recruitExisting: true, retainResults: false,
    },
    {
      name: 'plan-the-quarter', namespace: 'roundtable', table: 'personal', phase: 'Planning', objective: 'Plan next quarter; the planner picks the knights and chains.',
      startedAt: null, expiresAt: null, knights: null, chains: null, costBudgetUSD: '5.00', totalCost: '0.00',
      ttlSeconds: 86400, timeoutSeconds: 3600, roundTableRef: 'personal', metaMission: true, recruitExisting: false, retainResults: true,
    },
    {
      name: 'migrate-ci', namespace: 'roundtable-work', table: 'work', phase: 'Failed', objective: 'Move CI from the old runners to the work cluster.',
      startedAt: ago(86400), expiresAt: ago(3600), knights: ['lancelot', 'tristan'], chains: ['deploy-roundtable-ui'], costBudgetUSD: '20.00', totalCost: '19.70',
      ttlSeconds: 86400, timeoutSeconds: 7200, roundTableRef: 'work', metaMission: false, recruitExisting: false, retainResults: false,
    },
  ]
}

export const pageBriefings = [
  { name: '2026-11-27.md', dir: 'Briefings' },
  { name: '2026-11-26.md', dir: 'Briefings' },
  { name: '2026-11-26.md', dir: 'Roundtable' },
]

export const pageBriefingText = `# Morning briefing, 27 November 2026

## Fleet
- 3 of 5 knights online; **tristan** is degraded after 12 restarts.
- \`deploy-roundtable-ui\` failed at *rollout* (timed out after 600s).

## Spend
| Table | Today | Budget |
| --- | --- | --- |
| personal | $12.34 | $50.00 |
| work | $87.10 | $100.00 |
`

/** Task history that seeds the event feed (`/api/tasks`): Go emits only `result` events, oldest first, with `data` as an embedded object. */
export function pageTaskHistory() {
  return {
    results: [
      { type: 'result', subject: 'fleet-b.results.infra.tristan', table: 'work', data: { task_id: 'task-failed-1', knight: 'tristan', success: false, error: 'rollout timed out after 600s' }, timestamp: ago(6300) },
      { type: 'result', subject: 'fleet-a.results.security.galahad', table: 'personal', data: { task_id: 'task-done-1', knight: 'galahad', success: true }, timestamp: ago(65) },
    ],
  }
}

/** Per-knight queue state (`/api/queues`). */
export function pageQueues() {
  const q = (knight: string, table: string, pending: number, extra: Record<string, unknown> = {}) => ({
    knight, table, stream: `${table}-tasks`, consumer: `${knight}-consumer`, consumerFound: true, pending, ackPending: 0, redelivered: 0,
    waiting: 0, delivered: { consumerSeq: 120, streamSeq: 340 }, ackFloor: { consumerSeq: 118, streamSeq: 338 }, oldestWaitSeconds: 0,
    concurrency: 3, replicas: 1, readyReplicas: 1, freeSlots: 2, ...extra,
  })
  return [
    q('galahad', 'personal', 0),
    q('lancelot', 'work', 4, { ackPending: 5, oldestPendingAt: ago(420), oldestWaitSeconds: 420, freeSlots: 0 }),
    q('tristan', 'work', 2, { readyReplicas: 0, freeSlots: 0, oldestPendingAt: ago(900), oldestWaitSeconds: 900 }),
  ]
}

/** Session stats of one knight (`/api/fleet/<name>/session?type=stats`); offline knights have no session. */
export function pageSessionStats(k: Knight) {
  const online = k.status === 'online'
  // The API answers {} for a knight that is not ready.
  if (!online) return {}
  return {
    knight: k.name, supported: true,
    session: { ...sessionStats, cost: Number(k.totalCost ?? 0) / 10 },
    runtime: { ...runtimeStats, activeTasks: 1, model: k.model ?? runtimeStats.model },
  }
}

/** Part 3 (#743): the manifest the ScheduleForm edit story is filled from (an API-managed schedule: the form refuses Git-managed ones). */
export function pageScheduleManifest(s: Schedule = pageSchedules()[1]) {
  return {
    apiVersion: 'ai.roundtable.io/v1alpha1', kind: 'Trigger',
    metadata: { name: s.name, namespace: s.namespace },
    spec: {
      roundTableRef: { name: s.table },
      source: { schedule: { cron: s.cron, timeZone: s.timeZone } },
      target: { chainRef: { name: s.target.chain ?? s.name } },
      concurrency: { policy: 'Forbid' },
    },
  }
}

/** Part 3 (#743): the gateway's cron preview, the next five fire times from PAGE_NOW. */
export function pageSchedulePreview() {
  const times = [1, 2, 3, 4, 5].map((d) => {
    const t = new Date(PAGE_NOW + (19 + 24 * (d - 1)) * 3600 * 1000).toISOString()
    return { time: t, local: t.replace('T', ' ').replace(/:00\.000Z$/, ' UTC') }
  })
  return { times, timeZone: 'UTC' }
}

/** Part 3 (#743): endpoints of the form and live pages (MissionWizard, ScheduleForm, Tasks, Sessions, Chat, Live). */
function formAndLiveRoutes(): StubRoutes {
  return {
    '/api/config': { json: { fleetPrefix: 'fleet-a', namespace: 'roundtable' } },
    '/api/schedules/preview': () => ({ json: pageSchedulePreview() }),
    '/api/tables': () => ({ json: { tables: TABLES.map((name, i) => ({ name, prefix: `fleet-${'ab'[i]}` })) } }),
  }
}


// ---------- lists and details (part 2) ----------

export function pageChainGroups(): ChainRunGroup[] {
  return [
    { template: 'nightly-security-brief', runs: 3, phases: { Succeeded: 2, Failed: 1 }, lastStartTime: ago(5 * 3600), templateExists: true },
  ]
}

export function pageScheduleRuns(): ScheduleRun[] {
  return [
    { run: 'deploy-roundtable-ui-p9q1', time: ago(2 * 3600), outcome: 'failed', reason: 'task timed out after 30m', durationSeconds: 1800, costUSD: '0.31', resultAvailable: true, traceId: 'c'.repeat(32), turns: 12, toolCalls: 30 },
    { run: 'deploy-roundtable-ui-p9q0', time: ago(26 * 3600), outcome: 'succeeded', durationSeconds: 240, costUSD: '0.18', resultAvailable: true, turns: 6, toolCalls: 11 },
    { time: ago(50 * 3600), outcome: 'skipped', reason: 'Forbid: a run was still active', resultAvailable: false },
  ]
}

export function pageTriggers(): Trigger[] {
  return [
    {
      name: 'nightly-security-brief', namespace: 'roundtable', table: 'personal',
      source: { type: 'schedule', detail: '0 4 * * * (UTC)', cron: '0 4 * * *', timeZone: 'UTC' },
      targetChain: 'nightly-security-brief', targetKind: 'chain', concurrencyPolicy: 'Forbid', suspended: false,
      lastFiredAt: ago(5 * 3600), lastScheduledAt: ago(5 * 3600), nextScheduledAt: ago(-19 * 3600),
      recentFirings: [{ time: ago(5 * 3600), run: 'nightly-security-brief-x7k2' }], activeRuns: [],
      conditions: [{ type: 'Ready', status: 'True' }], ready: 'true',
    },
    {
      name: 'pr-opened', namespace: 'roundtable-work', table: 'work',
      source: { type: 'github', detail: 'github (reserved)' },
      targetChain: 'pr-pipeline', targetKind: 'chain', concurrencyPolicy: 'Allow', maxActive: 3, suspended: false,
      lastFiredAt: ago(1800), recentFirings: [{ time: ago(1800), run: 'pr-pipeline' }], activeRuns: ['pr-pipeline'],
      conditions: [{ type: 'Ready', status: 'True' }], ready: 'true',
    },
    {
      name: 'docs-changed-on-the-main-branch-of-the-documentation-repository', namespace: 'roundtable', table: 'personal',
      source: { type: 'nats', detail: 'events.docs.changed', subject: 'events.docs.changed' },
      targetChain: '', targetKind: 'knight', targetKnight: LONG_NAME, task: 'Review the changed pages', concurrencyPolicy: 'Forbid', suspended: true,
      recentFirings: [{ time: ago(7200), skipReason: 'suspended' }], activeRuns: [],
      conditions: [{ type: 'Ready', status: 'False', reason: 'SourceInvalid', message: 'subject has no stream' }], ready: 'false',
    },
  ]
}

export function pageQueueHistory(): KnightQueueHistory[] {
  const samples = (pending: number[]) => pending.map((p, i) => ({
    t: ago((pending.length - i) * 300), pending: p, ackPending: Math.min(p, 2), redelivered: 0, waiting: 1,
    replicas: p > 4 ? 3 : 1, readyReplicas: p > 4 ? 3 : 1, desiredReplicas: p > 4 ? 3 : 1, maxReplicas: 3,
  }))
  return [
    { knight: 'lancelot', intervalSeconds: 300, retentionSeconds: 3600, samples: samples([0, 1, 3, 5, 6, 7, 7]), events: [{ t: ago(1200), direction: 'up', from: 1, to: 3, source: 'hpa', reason: 'queue backlog' } as KnightQueueHistory['events'][number]] },
    { knight: 'galahad', intervalSeconds: 300, retentionSeconds: 3600, samples: samples([0, 0, 1, 1, 0, 1, 1]), events: [] },
  ]
}

export function pageGatewayRuns(): GatewayRun[] {
  return ([
    { run: 'pr-pipeline', chain: 'pr-pipeline', namespace: 'roundtable-work', phase: 'Running', source: 'trigger', ageSeconds: 1800, runningSeconds: 1800, traceId: 'a'.repeat(32), caller: 'pr-opened', issue: { repo: 'roundtable-k8s/roundtable-ui', number: 742 } },
    { run: 'nightly-security-brief-x7k2', chain: 'nightly-security-brief', namespace: 'roundtable', phase: 'Succeeded', source: 'trigger', ageSeconds: 5 * 3600, caller: 'nightly-security-brief' },
    { run: 'deploy-roundtable-ui', chain: 'deploy-roundtable-ui', namespace: 'roundtable-work', phase: 'Failed', source: 'gateway', ageSeconds: 7200, caller: LONG_NAME },
    { run: 'pickup-roundtable-ui-731', chain: 'pr-pipeline', namespace: 'roundtable-work', phase: 'Pending', source: 'pickup', ageSeconds: 40, issue: { repo: 'roundtable-k8s/roundtable-ui', number: 731 } },
  ]).map((r) => ({ done: r.phase === 'Succeeded' || r.phase === 'Failed', createdAt: ago(r.ageSeconds ?? 0), ...r }))
}

/** Detail endpoints of every fixture mission and schedule, plus the list pages' extra endpoints. */
function listAndDetailRoutes(): StubRoutes {
  const routes: StubRoutes = {
    '/api/chain-groups': () => ({ json: pageChainGroups() }),
    '/api/triggers': () => ({ json: pageTriggers() }),
    '/api/queues/history': () => ({ json: pageQueueHistory() }),
    '/api/history': { status: 503, body: '{"error":"history is not configured"}' },
    '/api/gateway/runs': () => ({ json: { runs: pageGatewayRuns() } }),
  }
  // Detail routes answer the full chain; the list below answers slim items, as the API does.
  for (const c of pageChains()) routes[`/api/chains/${c.name}`] = () => ({ json: c })
  for (const m of pageMissions()) {
    routes[`/api/missions/${encodeURIComponent(m.name)}`] = () => ({ json: { ...m, createdAt: ago(7300) } })
  }
  for (const s of pageSchedules()) {
    const base = `/api/schedules/${encodeURIComponent(s.namespace)}/${encodeURIComponent(s.name)}`
    // The same path takes PUT (edit) and DELETE; the page stories only read it.
    routes[base] = { method: 'GET', reply: () => ({ json: s }) }
    routes[`${base}/next`] = () => ({ json: { times: [1, 2, 3, 4, 5].map((d) => ({ time: ago(-68400 - (d - 1) * 86400), local: ago(-68400 - (d - 1) * 86400) })), timeZone: s.timeZone } })
    routes[`${base}/runs`] = () => ({ json: { runs: pageScheduleRuns() } })
    // ScheduleForm asks for ?format=json, ScheduleDetail shows the YAML text
    routes[`${base}/manifest`] = [
      { method: 'GET', query: { format: 'json' }, reply: () => ({ json: pageScheduleManifest(s) }) },
      { method: 'GET', reply: { text: `apiVersion: ai.roundtable.io/v1alpha1\nkind: Trigger\nmetadata:\n  name: ${s.name}\n  namespace: ${s.namespace}\n` } },
    ]
    for (const r of pageScheduleRuns().filter((r) => r.run)) {
      routes[`${base}/runs/${r.run}`] = () => ({ json: {
        schedule: s.name, target: 'tristan', run: r.run, phase: r.outcome === 'failed' ? 'Failed' : 'Succeeded', done: true,
        createdAt: r.time, startedAt: r.time, completedAt: r.time, task: { output: 'The deploy report: **3** PRs merged, one failed task.' },
      } })
    }
  }
  return routes
}

/** Every endpoint the page stories request, answered with the fixture fleet. */
export function loadedRoutes(): StubRoutes {
  return {
    ...formAndLiveRoutes(),
    '/api/fleet': () => ({ json: pageKnights }),
    '/api/cards': () => ({ json: { cards: pageCards } }),
    '/api/roundtables': () => ({ json: pageRoundTables }),
    '/api/chains': () => chainListReply(pageChains()),
    '/api/running': () => ({ json: runningReply(pageRunning()) }),
    '/api/dead-letters': () => ({ json: { deadLetters: pageDeadLetters(), total: 1 } }),
    '/api/schedules': () => ({ json: { schedules: pageSchedules() } }),
    '/api/missions': () => ({ json: pageMissions() }),
    '/api/tasks': () => ({ json: pageTaskHistory() }),
    '/api/briefings': () => ({ json: pageBriefings }),
    ...Object.fromEntries(pageKnights.map((k) => [`/api/fleet/${encodeURIComponent(k.name)}/session`, [
      { method: 'GET', query: { type: 'stats' }, reply: () => ({ json: pageSessionStats(k) }) },
      { method: 'GET', reply: { json: { entries: [] } } },
    ]])),
    '/api/health': { json: { status: 'ok', kubernetes: 'connected', nats: 'connected' } },
    '/api/queues': () => ({ json: pageQueues() }),
    '/api/chat/knights': () => ({
      json: { knights: pageKnights.map((k) => ({ name: k.name, namespace: k.namespace, domain: k.domain, model: k.model, roundTable: k.table, phase: k.phase, ready: k.ready, suspended: k.suspend, queue: { pending: 0, inFlight: k.status === 'online' ? 1 : 0 } })) },
    }),
    '/api/briefings/2026-11-27': { text: pageBriefingText },
    '/api/briefings/2026-11-26': { text: '# Briefing, 26 November 2026\n\nQuiet night.' },
    ...listAndDetailRoutes(),
  }
}

/** The same endpoints with nothing in them. */
export function emptyRoutes(): StubRoutes {
  const empty: Record<string, StubReply> = {
    '/api/fleet': { json: [] },
    '/api/cards': { json: { cards: [] } },
    '/api/roundtables': { json: [] },
    '/api/chains': { json: [] },
    '/api/running': { json: runningReply([]) },
    '/api/dead-letters': { json: { deadLetters: [], total: 0 } },
    '/api/schedules': { json: { schedules: [] } },
    '/api/missions': { json: [] },
    '/api/tasks': { json: { results: [] } },
    '/api/briefings': { json: [] },
    '/api/queues': { json: [] },
    '/api/chat/knights': { json: { knights: [] } },
    '/api/tables': { json: { tables: [] } },
    '/api/chain-groups': { json: [] },
    '/api/triggers': { json: [] },
    '/api/queues/history': { json: [] },
    '/api/history': { status: 503, body: '{"error":"history is not configured"}' },
    '/api/gateway/runs': { json: { runs: [] } },
  }
  return { ...mapRoutes(loadedRoutes(), () => ({ status: 404 })), ...empty }
}

/** Same routes, each answering `reply(path)`; a stub keeps its method and query. */
function mapRoutes(routes: StubRoutes, reply: (path: string) => StubReply): StubRoutes {
  return Object.fromEntries(Object.entries(routes).map(([path, route]): [string, StubRoutes[string]] => {
    if (Array.isArray(route)) return [path, route.map((stub) => ({ ...stub, reply: reply(path) }))]
    if (typeof route === 'object' && 'reply' in route) return [path, { ...route, reply: reply(path) }]
    return [path, reply(path)]
  }))
}

/** The stubbed routes for one page state: `loading` never answers, `error` answers 502 with the API's JSON error body. */
export function pageRoutes(state: PageState, overrides: StubRoutes = {}): StubRoutes {
  const base =
    state === 'loaded' ? loadedRoutes()
      : state === 'empty' ? emptyRoutes()
        : state === 'loading' ? mapRoutes(loadedRoutes(), () => 'pending')
          : mapRoutes(loadedRoutes(), () => ({ status: 502, body: '{"error":"upstream unavailable"}' }))
  // History is optional: pages hide their trend charts when it is not configured.
  // Usage is optional too: pages hide their usage charts when the API says it is not available (#765).
  return {
    '/api/history': { status: 503, body: '{"error":"history is not configured"}' },
    '/api/usage': { status: 503, body: '{"error":"usage not available"}' },
    ...base,
    ...overrides,
  }
}
