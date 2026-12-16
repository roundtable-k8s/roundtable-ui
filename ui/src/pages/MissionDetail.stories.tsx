import type { Meta, StoryObj } from '@storybook/react'
import { MissionDetailPage } from './MissionDetail'
import { pageStory } from '../test/pageStory'
import { pageKnights } from '../test/fixtures/pageApi'

const meta: Meta<typeof MissionDetailPage> = {
  title: 'Pages/MissionDetail',
  component: MissionDetailPage,
}
export default meta
type Story = StoryObj<typeof MissionDetailPage>

const route = { path: '/missions/:name', url: '/missions/harden-ingress' }

export const Loaded: Story = pageStory({ state: 'loaded', ...route, expect: ['Audit and tighten the ingress rules of every public service.', '$2.31 / $10.00'] })
/** The detail endpoint answers 404: the page's empty state. */
export const NotFound: Story = pageStory({ state: 'empty', ...route, expect: ['No mission named harden-ingress.'] })
export const Loading: Story = pageStory({ state: 'loading', ...route })
export const Error: Story = pageStory({ state: 'error', ...route, expect: ['Failed to load mission: upstream unavailable'] })

const failedMission = {
  name: 'nightly-audit', namespace: 'roundtable', table: 'personal', roundTableRef: 'personal', phase: 'Failed',
  objective: 'Audit last night’s deploys.', startedAt: '2026-11-25T06:00:00Z', completedAt: '2026-11-25T06:05:00Z', expiresAt: null,
  createdAt: '2026-11-25T06:00:00Z', knights: ['audit-scout'], chains: [], costBudgetUSD: '5', totalCost: '',
  ttlSeconds: 3600, timeoutSeconds: 900, metaMission: true,
  knightStatuses: [{ name: 'audit-scout', ready: false, tasksCompleted: 0, ephemeral: true }],
  conditions: [{ type: 'KnightsReady', status: 'False', reason: 'AssemblyTimeout', message: 'Knights not ready within 5m0s: [audit-scout]' }],
}

/** A failed mission (#851): the assembly timeout in plain words, its knight asleep, no cost yet. */
export const FailedAssemblyTimeout: Story = pageStory({
  state: 'loaded', path: '/missions/:name', url: '/missions/nightly-audit',
  routes: {
    '/api/missions/nightly-audit': () => ({ json: failedMission }),
    '/api/missions/nightly-audit/results': { status: 404, body: '{"error":"no results stored"}' },
    '/api/fleet': () => ({ json: [...pageKnights, { ...pageKnights[0], name: 'audit-scout', status: 'scaled-to-zero', ready: false, suspend: false, pods: [] }] }),
  },
  expect: ['The mission gave up because knight audit-scout was not ready in time.', 'Asleep', 'no cost yet / $5.00'],
})
