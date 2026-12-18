import { describe, it, expect } from 'vitest'
import {
  reasonLabel,
  applyRunningDelta,
  countByStatus,
  filterRunning,
  formatRunningAge,
  parseRunningDelta,
  parseRunningResponse,
  toRunningTask,
  type RunningTask,
} from './running'

const task = (over: Partial<RunningTask> = {}): RunningTask => ({
  taskId: 't1',
  knight: 'galahad',
  status: 'running',
  startedAt: '2026-11-24T10:00:00Z',
  ...over,
})

describe('parseRunningResponse', () => {
  it('accepts {tasks: [...]} and a bare array, dropping invalid entries', () => {
    const body = { tasks: [task(), { taskId: 'x' }, null, task({ taskId: 't2', status: 'bogus' as never })] }
    const m = parseRunningResponse(body)
    expect([...m.keys()]).toEqual(['t1', 't2'])
    expect(m.get('t2')!.status).toBe('running')
    expect(parseRunningResponse([task()]).size).toBe(1)
    expect(parseRunningResponse('nope').size).toBe(0)
  })

  it('drops a malformed lastTool', () => {
    const m = parseRunningResponse([{ ...task(), lastTool: 'Bash' }])
    expect(m.get('t1')!.lastTool).toBeUndefined()
  })

  it('treats a body that is neither an array nor an object with tasks as empty', () => {
    expect(parseRunningResponse(null).size).toBe(0)
    expect(parseRunningResponse({}).size).toBe(0)
    expect(parseRunningResponse({ tasks: 'x' }).size).toBe(0)
  })
})

describe('toRunningTask', () => {
  it('drops entries whose taskId or knight is not a non-empty string, and defaults an unknown status to running', () => {
    expect(toRunningTask({ ...task(), taskId: '' })).toBeNull()
    expect(toRunningTask({ ...task(), taskId: 42 })).toBeNull()
    expect(toRunningTask({ ...task(), knight: '' })).toBeNull()
    expect(toRunningTask({ ...task(), knight: ['galahad'] })).toBeNull()
    expect(toRunningTask({ ...task(), status: '' })!.status).toBe('running')
    expect(toRunningTask({ ...task(), status: 'bogus' })!.status).toBe('running')
  })

  it('keeps a well-formed lastTool and drops one whose tool is not a string', () => {
    const lastTool = { tool: 'Bash', type: 'tool.started', argsSummary: 'ls' }
    expect(toRunningTask({ ...task(), lastTool })!.lastTool).toEqual(lastTool)
    expect(toRunningTask({ ...task(), lastTool: { tool: 42 } })!.lastTool).toBeUndefined()
    expect(toRunningTask({ ...task(), lastTool: { type: 'tool.started' } })!.lastTool).toBeUndefined()
  })

  it('keeps a string startedAt and uses an empty string otherwise', () => {
    expect(toRunningTask(task())!.startedAt).toBe('2026-11-24T10:00:00Z')
    expect(toRunningTask({ taskId: 'a', knight: 'b' })!.startedAt).toBe('')
    expect(toRunningTask({ ...task(), startedAt: 123 })!.startedAt).toBe('')
  })
})

describe('parseRunningDelta / applyRunningDelta', () => {
  it('upserts, updates and removes (start → heartbeat → finish)', () => {
    let m: ReadonlyMap<string, RunningTask> = new Map()
    m = applyRunningDelta(m, parseRunningDelta({ op: 'upsert', task: task() })!)
    expect(m.get('t1')!.status).toBe('running')
    m = applyRunningDelta(m, parseRunningDelta({ op: 'upsert', task: task({ status: 'stale', costUsd: 0.5 }) })!)
    expect(m.get('t1')).toMatchObject({ status: 'stale', costUsd: 0.5 })
    m = applyRunningDelta(m, parseRunningDelta({ op: 'remove', taskId: 't1' })!)
    expect(m.size).toBe(0)
  })

  it('replaces everything on snapshot', () => {
    const m = applyRunningDelta(new Map([['old', task({ taskId: 'old' })]]), parseRunningDelta({ op: 'snapshot', tasks: [task()] })!)
    expect([...m.keys()]).toEqual(['t1'])
  })

  it('returns the same map when removing an unknown task', () => {
    const m = new Map([['t1', task()]])
    expect(applyRunningDelta(m, { op: 'remove', taskId: 'zz' })).toBe(m)
  })

  it('rejects unknown or malformed deltas', () => {
    expect(parseRunningDelta(null)).toBeNull()
    expect(parseRunningDelta({ op: 'explode' })).toBeNull()
    expect(parseRunningDelta({ op: 'upsert', task: { knight: 'x' } })).toBeNull()
    expect(parseRunningDelta({ op: 'remove' })).toBeNull()
  })

  it('rejects a remove whose taskId is not a non-empty string', () => {
    expect(parseRunningDelta({ op: 'remove', taskId: '' })).toBeNull()
    expect(parseRunningDelta({ op: 'remove', taskId: 42 })).toBeNull()
  })
})

describe('filterRunning / countByStatus', () => {
  const all = [
    task({ taskId: 'a', knight: 'galahad', chainName: 'c1', startedAt: '2026-11-24T10:02:00Z' }),
    task({ taskId: 'b', knight: 'lancelot', status: 'stale', startedAt: '2026-11-24T10:01:00Z' }),
    task({ taskId: 'c', knight: 'galahad', status: 'lost', chainName: 'c2', startedAt: '2026-11-24T10:00:00Z' }),
  ]

  it('filters by knight, chain and status and sorts oldest first', () => {
    expect(filterRunning(all, {}).map((t) => t.taskId)).toEqual(['c', 'b', 'a'])
    expect(filterRunning(all, { knight: 'galahad' }).map((t) => t.taskId)).toEqual(['c', 'a'])
    expect(filterRunning(all, { chain: 'c1' }).map((t) => t.taskId)).toEqual(['a'])
    expect(filterRunning(all, { status: 'stale' }).map((t) => t.taskId)).toEqual(['b'])
  })

  it('counts by status', () => {
    expect(countByStatus(all)).toEqual({ running: 1, stale: 1, lost: 1 })
  })

  it('sorts a task with no startedAt first, then breaks ties by taskId', () => {
    const tasks = [
      task({ taskId: 'z', startedAt: '' }),
      task({ taskId: 'a', startedAt: '2026-11-24T10:00:00Z' }),
    ]
    expect(filterRunning(tasks, {}).map((t) => t.taskId)).toEqual(['z', 'a'])
    expect(filterRunning([...tasks].reverse(), {}).map((t) => t.taskId)).toEqual(['z', 'a'])
    const same = [task({ taskId: 'b' }), task({ taskId: 'a' })]
    expect(filterRunning(same, {}).map((t) => t.taskId)).toEqual(['a', 'b'])
  })
})

describe('formatRunningAge', () => {
  const now = Date.parse('2026-11-24T12:00:00Z')
  it('formats seconds, minutes and hours', () => {
    expect(formatRunningAge('2026-11-24T11:59:48Z', now)).toBe('12s')
    expect(formatRunningAge('2026-11-24T11:55:57Z', now)).toBe('4m 3s')
    expect(formatRunningAge('2026-11-24T09:55:00Z', now)).toBe('2h 5m')
    expect(formatRunningAge(undefined, now)).toBe('—')
    expect(formatRunningAge('garbage', now)).toBe('—')
    expect(formatRunningAge('2026-11-24T12:00:05Z', now)).toBe('0s')
  })
})

describe('applyRunningDelta table', () => {
  const base = { taskId: 'a', knight: 'galahad', status: 'running' as const, startedAt: '2026-11-24T10:00:00Z' }
  it('keeps the known table when an upsert has none', () => {
    const prev = new Map([['a', { ...base, table: 'alpha' }]])
    const next = applyRunningDelta(prev, { op: 'upsert', task: { ...base, table: '' } })
    expect(next.get('a')!.table).toBe('alpha')
  })
  it('takes the table an upsert carries', () => {
    const prev = new Map([['a', { ...base, table: 'alpha' }]])
    const next = applyRunningDelta(prev, { op: 'upsert', task: { ...base, table: 'beta' } })
    expect(next.get('a')!.table).toBe('beta')
  })
  it('keeps the known table when an upsert is tagged "none"', () => {
    const prev = new Map([['a', { ...base, table: 'alpha' }]])
    const next = applyRunningDelta(prev, { op: 'upsert', task: { ...base, table: 'none' } })
    expect(next.get('a')!.table).toBe('alpha')
  })
  it('stores "none" for an unknown task', () => {
    const next = applyRunningDelta(new Map(), { op: 'upsert', task: { ...base, table: 'none' } })
    expect(next.get('a')!.table).toBe('none')
  })
  it('does not adopt a "none" table from the previous state when the upsert has none', () => {
    const prev = new Map([['a', { ...base, table: 'none' }]])
    const next = applyRunningDelta(prev, { op: 'upsert', task: { ...base } })
    expect(next.get('a')!.table).toBeUndefined()
    const blank = applyRunningDelta(prev, { op: 'upsert', task: { ...base, table: '' } })
    expect(blank.get('a')!.table).toBeFalsy()
  })
  it('replaces a "none" table with a real one', () => {
    const prev = new Map([['a', { ...base, table: 'none' }]])
    const next = applyRunningDelta(prev, { op: 'upsert', task: { ...base, table: 'beta' } })
    expect(next.get('a')!.table).toBe('beta')
  })
})

describe('reasonLabel', () => {
  it('maps the API tokens to readable labels and passes unknown values through', () => {
    expect(reasonLabel('pod_gone')).toBe('Pod gone')
    expect(reasonLabel('max_deliveries')).toBe('Max deliveries reached')
    expect(reasonLabel('something else')).toBe('something else')
  })
})
