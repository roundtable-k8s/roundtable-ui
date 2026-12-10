import type { UsageResponse, UsageRow } from '../../lib/usage'

/** A week ending 2026-03-01 (UTC). The oldest record is on 2026-02-25, so 02-23 and 02-24 are "no data". */
export const USAGE_NOW = Date.parse('2026-03-01T12:00:00Z')

const tk = (input: number, output: number) => ({ input, output, cacheRead: input * 2, cacheWrite: 0 })

/** The gateway sends every row with cost, tokens, duration, turns and tool calls (OpenAPI UsageSummary, #799). */
const full = (rows: UsageRow[]): UsageRow[] => rows.map((r) => ({ costUSD: 0, tokens: tk(0, 0), durationMs: 0, turns: 0, toolCalls: 0, ...r }))

/** Grouped by knight. galahad's pod scaled to zero after one task on 02-27; its cost is still here. */
export const usageByKnight: UsageResponse = {
  oldestRecordAt: '2026-02-25T08:00:00Z',
  rows: full([
    { bucket: '2026-02-25T00:00:00Z', group: { knight: 'lancelot' }, tasks: 3, costUSD: 2.5, tokens: tk(1000, 400) },
    { bucket: '2026-02-26T00:00:00Z', group: { knight: 'lancelot' }, tasks: 2, costUSD: 1.5, tokens: tk(800, 300) },
    { bucket: '2026-02-27T00:00:00Z', group: { knight: 'galahad' }, tasks: 1, costUSD: 1.25, tokens: tk(500, 200) },
    { bucket: '2026-02-27T00:00:00Z', group: { knight: 'lancelot' }, tasks: 1, costUSD: 0.75, tokens: tk(300, 100) },
  ]),
}

export const usageByModel: UsageResponse = {
  oldestRecordAt: usageByKnight.oldestRecordAt,
  rows: full([
    { bucket: '2026-02-25T00:00:00Z', group: { model: 'sonnet' }, tasks: 3, costUSD: 2.5 },
    { bucket: '2026-02-26T00:00:00Z', group: { model: 'opus' }, tasks: 2, costUSD: 1.5 },
    { bucket: '2026-02-27T00:00:00Z', group: { model: 'sonnet' }, tasks: 2, costUSD: 2 },
  ]),
}

export const usageByKind: UsageResponse = {
  oldestRecordAt: usageByKnight.oldestRecordAt,
  rows: full([
    { bucket: '2026-02-25T00:00:00Z', group: { kind: 'task' }, tasks: 3, costUSD: 2.5 },
    { bucket: '2026-02-26T00:00:00Z', group: { kind: 'step' }, tasks: 2, costUSD: 1.5 },
    { bucket: '2026-02-27T00:00:00Z', group: { kind: 'task' }, tasks: 2, costUSD: 2 },
  ]),
}

/** Grouped by knight and status. */
export const usageByStatus: UsageResponse = {
  oldestRecordAt: usageByKnight.oldestRecordAt,
  rows: full([
    { bucket: '2026-02-25T00:00:00Z', group: { knight: 'galahad', status: 'succeeded' }, tasks: 3 },
    { bucket: '2026-02-25T00:00:00Z', group: { knight: 'galahad', status: 'failed' }, tasks: 1 },
    { bucket: '2026-02-27T00:00:00Z', group: { knight: 'galahad', status: 'succeeded' }, tasks: 2 },
    { bucket: '2026-02-27T00:00:00Z', group: { knight: 'lancelot', status: 'failed' }, tasks: 2 },
  ]),
}

export const usageEmpty: UsageResponse = { oldestRecordAt: null, rows: [] }
