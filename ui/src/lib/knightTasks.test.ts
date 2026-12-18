import { describe, it, expect } from 'vitest'
import { schedulesFor, taskRows } from './knightTasks'
import type { Schedule } from './schedules'

const sched = (name: string, target: Schedule['target'], over: Partial<Schedule> = {}): Schedule => ({
  name, namespace: 'ns', cron: '* * * * *', timeZone: 'UTC', target, suspended: false, managedBy: 'api', ...over,
})

describe('schedulesFor', () => {
  it('keeps only knight-kind schedules with the same name', () => {
    const list = [
      sched('a', { kind: 'knight', summary: '', knight: 'galahad' }),
      sched('b', { kind: 'knight', summary: '', knight: 'bors' }),
      sched('c', { kind: 'chain', summary: '', chain: 'x' }),
      sched('d', { kind: 'chain', summary: '', knight: 'galahad' }),
      sched('e', { kind: 'chain', summary: '', knight: 'galahad' }, { table: 't1' }),
    ]
    expect(schedulesFor('galahad', undefined, list).map((s) => s.name)).toEqual(['a'])
  })
  it('requires equal tables when both sides have one', () => {
    const k = { kind: 'knight', summary: '', knight: 'galahad' } as Schedule['target']
    const list = [sched('alpha', k, { table: 'alpha' }), sched('beta', k, { table: 'beta' }), sched('none', k)]
    expect(schedulesFor('galahad', 'alpha', list).map((s) => s.name)).toEqual(['alpha', 'none'])
    expect(schedulesFor('galahad', 'none', list).map((s) => s.name)).toEqual(['alpha', 'beta', 'none'])
    expect(schedulesFor('galahad', undefined, list)).toHaveLength(3)
  })
  it('treats a schedule whose table is "none" as having no table', () => {
    const k = { kind: 'knight', summary: '', knight: 'galahad' } as Schedule['target']
    const list = [sched('none', k, { table: 'none' }), sched('alpha', k, { table: 'alpha' })]
    expect(schedulesFor('galahad', 'alpha', list).map((s) => s.name)).toEqual(['none', 'alpha'])
  })
  it('tolerates a missing list', () => {
    expect(schedulesFor('x', undefined, undefined)).toEqual([])
  })
  it('skips a schedule with no target instead of throwing', () => {
    const k = { kind: 'knight', summary: '', knight: 'galahad' } as Schedule['target']
    const list = [sched('bare', undefined as unknown as Schedule['target']), sched('a', k)]
    expect(schedulesFor('galahad', undefined, list).map((s) => s.name)).toEqual(['a'])
  })
})

describe('taskRows', () => {
  it('accepts {tasks} or an array and drops rows without an ID', () => {
    const t = { taskId: 't1', status: 'succeeded', cost: 0.5, durationMs: 1200, createdAt: '2026-01-01T00:00:00Z', traceId: 'ab' }
    expect(taskRows({ tasks: [t, { status: 'x' }, null] })).toEqual([t])
    expect(taskRows([t])).toHaveLength(1)
  })
  it('returns [] for garbage and defaults status', () => {
    expect(taskRows(null)).toEqual([])
    expect(taskRows({ tasks: 3 })).toEqual([])
    expect(taskRows([{ taskId: 'q' }])[0].status).toBe('unknown')
  })
})

describe('taskRows value parsing', () => {
  it('reads numeric strings as numbers and leaves blank or null values unset', () => {
    const [a, b, c, d] = taskRows([
      { taskId: 'a', durationMs: '1200', cost: '0.5' },
      { taskId: 'b', durationMs: '  ' },
      { taskId: 'c', durationMs: '' },
      { taskId: 'd', durationMs: null, cost: '' },
    ])
    expect(a).toMatchObject({ durationMs: 1200, cost: 0.5 })
    expect(b.durationMs).toBeUndefined()
    expect(c.durationMs).toBeUndefined()
    expect(d.durationMs).toBeUndefined()
    expect(d.cost).toBeUndefined()
  })
  it('drops NaN, Infinity and non-numeric durations', () => {
    const [a, b, c] = taskRows([
      { taskId: 'a', durationMs: NaN, cost: Infinity },
      { taskId: 'b', durationMs: 'abc' },
      { taskId: 'c', durationMs: -Infinity },
    ])
    expect(a.durationMs).toBeUndefined()
    expect(a.cost).toBeUndefined()
    expect(b.durationMs).toBeUndefined()
    expect(c.durationMs).toBeUndefined()
  })
  it('keeps only non-empty string fields', () => {
    const rows = taskRows([
      { taskId: 'a', status: 5, createdAt: 7, traceId: 9 },
      { taskId: 'b', status: '', createdAt: '', traceId: '' },
      { taskId: 42, status: 'succeeded' },
    ])
    expect(rows).toHaveLength(2)
    expect(rows[0]).toEqual({ taskId: 'a', status: 'unknown', createdAt: undefined, durationMs: undefined, cost: undefined, traceId: undefined })
    expect(rows[1].status).toBe('unknown')
    expect(rows[1].createdAt).toBeUndefined()
    expect(rows[1].traceId).toBeUndefined()
  })
})
