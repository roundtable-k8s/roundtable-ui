import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  applyChainUpdate, elapsedLabel, fanOutCounts, heartbeatLabel, loopLabel, loopRounds, roundFailed,
  appendPage, formatBytes, nextRunClock, phaseWords, runGroupSummary, upsertNewestFirst,
  isTerminalPhase, parseChainUpdate, runningHref, scheduleSummary, skipReasonText, sortedItems, sortScheduledFirst,
} from './chains'
import { fanOutChain, prPipelineChain } from '../test/fixtures/chains'
import type { Chain } from './types'

describe('fanOutCounts', () => {
  it('uses the operator counters, which include omitted items', () => {
    const f = fanOutChain().steps![1].fanOut!
    expect(fanOutCounts(f)).toEqual({ total: 12, done: 6, running: 2, failed: 1, skipped: 0, pending: 3, omitted: 5 })
  })

  it('falls back to counting listed items when counters are absent', () => {
    const c = fanOutCounts({ total: 4, items: [
      { index: 0, phase: 'Succeeded' }, { index: 1, phase: 'Running' }, { index: 2, phase: 'Failed' },
    ] })
    expect(c).toEqual({ total: 4, done: 1, running: 1, failed: 1, skipped: 0, pending: 1, omitted: 0 })
  })
})

it('sortedItems puts running first, then failed, then finished', () => {
  expect(sortedItems(fanOutChain().steps![1].fanOut!).map(i => i.index)).toEqual([7, 8, 3, 6])
})

describe('skipReasonText', () => {
  it('explains when-skips with the expression', () => {
    expect(skipReasonText({ skipReason: 'WhenFalse', when: 'x == 1' })).toBe('when evaluated to false: x == 1')
  })
  it('prefers the API skipMessage when present', () => {
    expect(skipReasonText({ skipReason: 'WhenFalse', when: 'x == 1', skipMessage: 'api says so' })).toBe('api says so')
    expect(skipReasonText({ skipReason: 'WhenFalse', when: 'x == 1', skipMessage: '' })).toBe('when evaluated to false: x == 1')
  })
  it('does not repeat "skipped" for the real API chain-failed message', () => {
    const text = skipReasonText({ skipReason: 'ChainFailed', skipMessage: 'the chain failed before this step ran' })
    expect(`Skipped: ${text}`).toBe('Skipped: the chain failed before this step ran')
  })
  it('explains chain-failed skips and passes unknown reasons through', () => {
    expect(skipReasonText({ skipReason: 'ChainFailed' })).toBe('the chain failed before this step ran')
    expect(skipReasonText({ skipReason: 'Cancelled' })).toBe('Cancelled')
    expect(skipReasonText({})).toBe('no reason reported')
  })
})

it('loop rounds and label', () => {
  const loop = prPipelineChain().steps![1].loop!
  expect(loopLabel(loop)).toBe('round 2/5')
  expect(loopRounds(loop).map(r => r.iteration)).toEqual([2, 1])
})

it('roundFailed flags a failed or errored body step', () => {
  expect(roundFailed({ iteration: 1, steps: [{ name: 'a', phase: 'Succeeded' }] })).toBe(false)
  expect(roundFailed({ iteration: 1, steps: [{ name: 'a', phase: 'Succeeded' }, { name: 'b', phase: 'Failed' }] })).toBe(true)
  expect(roundFailed({ iteration: 1, steps: [{ name: 'a', phase: 'Succeeded', error: 'x' }] })).toBe(true)
})

it('elapsed and heartbeat labels', () => {
  const now = Date.parse('2026-11-24T10:01:05Z')
  expect(elapsedLabel({ startTime: '2026-11-24T10:00:00Z' }, now)).toBe('1m 5s')
  expect(elapsedLabel({ inFlight: { elapsedMs: 30000 } })).toBe('30s')
  expect(elapsedLabel({})).toBe('—')
  expect(heartbeatLabel({ inFlight: { elapsedMs: 0, heartbeatAgeMs: 4000 } })).toBe('4s ago')
  expect(runningHref('a b')).toBe('/live?task=a%20b')
})

describe('chain WS updates', () => {
  const chains: Chain[] = [fanOutChain(), prPipelineChain()]

  it('upserts in place and appends new chains', () => {
    const changed = { ...prPipelineChain(), phase: 'Succeeded' }
    const u = parseChainUpdate(changed, { type: 'chain', op: 'upsert' })!
    const next = applyChainUpdate(chains, u)
    expect(next.map(c => [c.name, c.phase])).toEqual([['doc-sweep', 'Running'], ['pr-pipeline', 'Succeeded']])

    const added = applyChainUpdate(chains, parseChainUpdate({ ...fanOutChain(), name: 'new' })!)
    expect(added.map(c => c.name)).toEqual(['doc-sweep', 'pr-pipeline', 'new'])
  })

  it('deletes on op=delete and ignores malformed messages', () => {
    const u = parseChainUpdate({ name: 'doc-sweep', namespace: 'roundtable' }, { op: 'delete' })!
    expect(applyChainUpdate(chains, u).map(c => c.name)).toEqual(['pr-pipeline'])
    expect(parseChainUpdate(null)).toBeNull()
    expect(parseChainUpdate(function demo() {})).toBeNull()
    expect(parseChainUpdate({ phase: 'x' })).toBeNull()
  })
})

describe('scheduled chains', () => {
  const mk = (name: string, extra: Partial<Chain> = {}) => ({ name, namespace: 'n', phase: '', ...extra } as Chain)
  it('sorts scheduled chains first, soonest next run first', () => {
    const out = sortScheduledFirst([
      mk('plain'),
      mk('late', { schedule: '0 1 * * *', nextScheduledAt: '2026-11-27T01:00:00Z' }),
      mk('soon', { schedule: '0 1 * * *', nextScheduledAt: '2026-11-26T01:00:00Z' }),
    ])
    expect(out.map(c => c.name)).toEqual(['soon', 'late', 'plain'])
  })
  it('summarises next and last runs', () => {
    const c = mk('a', { schedule: '0 11 * * *', timeZone: 'UTC', nextScheduledAt: '2026-11-26T11:00:00Z', lastScheduledAt: '2026-11-25T11:00:00Z' })
    const s = scheduleSummary(c, () => 'in 14h', () => '3h ago')
    expect(s).toContain('next in 14h (')
    expect(s).toContain('UTC)')
    expect(s).toContain('last ran 3h ago')
    expect(scheduleSummary({ ...c, suspend: true }, () => 'x', () => 'y')).toMatch(/^suspended/)
    expect(scheduleSummary(mk('p'), () => 'x', () => 'y')).toBe('')
  })
})

describe('isTerminalPhase', () => {
  it.each(['Succeeded', 'Failed', 'PartiallySucceeded'])('%s is terminal', p => expect(isTerminalPhase(p)).toBe(true))
  it.each(['Idle', 'Running', 'Suspended', 'Completed', 'Cancelled', 'TimedOut', '', undefined])('%s is not terminal', p => expect(isTerminalPhase(p)).toBe(false))
})

describe('fanOutCounts details', () => {
  it('counts Completed as done and ignores unknown phases', () => {
    const c = fanOutCounts({ total: 0, items: [
      { index: 0, phase: 'Completed' }, { index: 1, phase: 'Succeeded' }, { index: 2, phase: 'Skipped' }, { index: 3, phase: 'Skipped' },
    ] })
    expect(c).toEqual({ total: 4, done: 2, running: 0, failed: 0, skipped: 2, pending: 0, omitted: 0 })
  })
  it('handles missing items and a null item list', () => {
    expect(fanOutCounts({ total: 0 })).toEqual({ total: 0, done: 0, running: 0, failed: 0, skipped: 0, pending: 0, omitted: 0 })
    expect(fanOutCounts({ total: 0, items: null }).total).toBe(0)
  })
  it('adds omitted items to the listed ones when total is smaller', () => {
    const c = fanOutCounts({ total: 0, omittedItems: 5, items: [{ index: 0, phase: 'Pending' }, { index: 1, phase: 'Pending' }] })
    expect(c.total).toBe(7)
    expect(c.omitted).toBe(5)
    expect(fanOutCounts({ total: 0, items: [{ index: 0, phase: 'Pending' }, { index: 1, phase: 'Pending' }] }).total).toBe(2)
    expect(fanOutCounts({ total: 9, items: [{ index: 0, phase: 'Pending' }] }).total).toBe(9)
  })
  it('treats a single counter as the full counter set', () => {
    const c = fanOutCounts({ total: 10, failed: 3, items: [{ index: 0, phase: 'Running' }, { index: 1, phase: 'Succeeded' }] })
    expect(c).toMatchObject({ done: 0, running: 0, failed: 3, skipped: 0, pending: 7 })
  })
  it('derives pending from the other counters when pending is absent', () => {
    const c = fanOutCounts({ total: 20, succeeded: 4, running: 3, failed: 2, skipped: 1 })
    expect(c.pending).toBe(10)
    expect(fanOutCounts({ total: 3, succeeded: 4, running: 3, failed: 2, skipped: 1 }).pending).toBe(0)
  })
  it('reads the skipped counter and trusts an explicit pending counter', () => {
    const c = fanOutCounts({ total: 20, pending: 2, succeeded: 4, running: 3, failed: 2, skipped: 5 })
    expect(c).toMatchObject({ skipped: 5, pending: 2 })
    expect(fanOutCounts({ total: 5, pending: 0, succeeded: 5 }).pending).toBe(0)
  })
})

describe('sortedItems details', () => {
  it('orders running, failed, succeeded, pending, each by index', () => {
    const items = [
      { index: 5, phase: 'Pending' }, { index: 4, phase: 'Succeeded' }, { index: 3, phase: 'Failed' },
      { index: 2, phase: 'Running' }, { index: 1, phase: 'Pending' }, { index: 0, phase: 'Succeeded' },
      { index: 7, phase: 'Failed' }, { index: 6, phase: 'Running' },
    ]
    expect(sortedItems({ total: 8, items }).map(i => i.index)).toEqual([2, 6, 3, 7, 0, 4, 1, 5])
  })
  it('does not reorder the original list and tolerates no items', () => {
    const items = [{ index: 1, phase: 'Pending' }, { index: 0, phase: 'Running' }]
    sortedItems({ total: 2, items })
    expect(items.map(i => i.index)).toEqual([1, 0])
    expect(sortedItems({ total: 0 })).toEqual([])
  })
})

describe('skip reasons and loops, edge cases', () => {
  it('omits the expression when a when-skip has none', () => {
    expect(skipReasonText({ skipReason: 'WhenFalse' })).toBe('when evaluated to false')
  })
  it('falls back to the when expression for an empty or missing reason', () => {
    expect(skipReasonText({ skipReason: '', when: 'x' })).toBe('when: x')
    expect(skipReasonText({ when: 'y' })).toBe('when: y')
    expect(skipReasonText({ skipReason: '' })).toBe('no reason reported')
  })
  it('loopRounds tolerates a loop without rounds', () => {
    expect(loopRounds({ iteration: 1 } as never)).toEqual([])
  })
  it('loopLabel omits the maximum when none is set', () => {
    expect(loopLabel({ iteration: 3 } as never)).toBe('round 3')
  })
})

describe('labels, edge cases', () => {
  it('shows a dash when no heartbeat is known', () => {
    expect(heartbeatLabel({})).toBe('—')
    expect(heartbeatLabel({ inFlight: { elapsedMs: 5 } })).toBe('—')
  })
  it('shows a dash when elapsed time is unknown', () => {
    expect(elapsedLabel({ inFlight: { heartbeatAgeMs: 1 } as never })).toBe('—')
  })
  it('uses completionTime as the end when present', () => {
    expect(elapsedLabel({ startTime: '2026-11-24T10:00:00Z', completionTime: '2026-11-24T10:00:30Z' }, Date.parse('2027-01-01T00:00:00Z'))).toBe('30s')
  })
})

describe('formatBytes', () => {
  it('uses B below 1 KB, KB below 1 MB, MB above', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1023)).toBe('1023 B')
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(1024 * 1024 - 1)).toBe('1024.0 KB')
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB')
  })
})

describe('parseChainUpdate details', () => {
  it('rejects non-objects and bad or empty names', () => {
    expect(parseChainUpdate('chain')).toBeNull()
    expect(parseChainUpdate(5)).toBeNull()
    expect(parseChainUpdate({ name: '' })).toBeNull()
    expect(parseChainUpdate({ name: 5 })).toBeNull()
  })
  it('defaults a missing or non-string namespace to empty', () => {
    expect(parseChainUpdate({ name: 'a' })).toEqual({ op: 'upsert', chain: { name: 'a', namespace: '' } })
    expect(parseChainUpdate({ name: 'a', namespace: 5 }, { op: 'delete' })).toEqual({ op: 'delete', name: 'a', namespace: '' })
    expect(parseChainUpdate({ name: 'a', namespace: 'ns' })).toMatchObject({ chain: { namespace: 'ns' } })
  })
})

describe('list updates, edge cases', () => {
  const mk = (name: string, namespace = 'n', phase = ''): Chain => ({ name, namespace, phase }) as Chain
  it('delete of an unknown chain returns the same list', () => {
    const list = [mk('a')]
    expect(applyChainUpdate(list, { op: 'delete', name: 'zzz', namespace: 'n' })).toBe(list)
    expect(applyChainUpdate(list, { op: 'delete', name: 'a', namespace: 'other' })).toBe(list)
  })
  it('replaces the first entry and leaves the input list untouched', () => {
    const list = [mk('a'), mk('b')]
    const next = applyChainUpdate(list, { op: 'upsert', chain: mk('a', 'n', 'Done') })
    expect(next.map(c => c.phase)).toEqual(['Done', ''])
    expect(list[0].phase).toBe('')
    expect(applyChainUpdate(list, { op: 'upsert', chain: mk('b', 'n', 'Done') }).map(c => c.phase)).toEqual(['', 'Done'])
  })
  it('upsertNewestFirst puts new chains first and replaces known ones in place', () => {
    const list = [mk('a'), mk('b')]
    expect(upsertNewestFirst(list, mk('c')).map(c => c.name)).toEqual(['c', 'a', 'b'])
    const replaced = upsertNewestFirst(list, mk('a', 'n', 'Done'))
    expect(replaced.map(c => [c.name, c.phase])).toEqual([['a', 'Done'], ['b', '']])
    expect(list[0].phase).toBe('')
    expect(upsertNewestFirst(list, mk('b', 'n', 'Done')).map(c => c.phase)).toEqual(['', 'Done'])
    expect(upsertNewestFirst(list, mk('a', 'other')).map(c => c.name)).toEqual(['a', 'a', 'b'])
  })
  it('appendPage skips chains already in the list', () => {
    const list = [mk('a'), mk('b')]
    expect(appendPage(list, [mk('b', 'n', 'new'), mk('c'), mk('a', 'other')]).map(c => [c.name, c.namespace, c.phase]))
      .toEqual([['a', 'n', ''], ['b', 'n', ''], ['c', 'n', ''], ['a', 'other', '']])
  })
})

describe('runGroupSummary', () => {
  afterEach(() => vi.useRealTimers())
  const g = (over: Partial<Parameters<typeof runGroupSummary>[0]>) => ({ template: 't', runs: 3, phases: {}, templateExists: true, ...over })
  it('words phases', () => {
    expect(phaseWords('PartiallySucceeded')).toBe('partially succeeded')
  })
  it('orders phases by rank, drops zero counts and sorts unknown ones by name last', () => {
    const s = runGroupSummary(g({ runs: 20, phases: { Zed: 1, Failed: 2, Alpha: 3, Succeeded: 4, Pending: 5, StepRunning: 6, Running: 7, PartiallySucceeded: 8, Gone: 0 } }))
    expect(s).toBe('t: 20 runs, 7 running, 6 step running, 5 pending, 4 succeeded, 8 partially succeeded, 2 failed, 3 alpha, 1 zed')
  })
  it('puts a known phase before an unknown one regardless of name', () => {
    expect(runGroupSummary(g({ phases: { Aaa: 1, Running: 2 } }))).toBe('t: 3 runs, 2 running, 1 aaa')
  })
  it('uses the singular for one run and tolerates missing phases', () => {
    expect(runGroupSummary(g({ runs: 1, phases: undefined as never }))).toBe('t: 1 run')
    expect(runGroupSummary(g({ runs: 0 }))).toBe('t: 0 runs')
  })
  it('appends the relative start time of the newest copy', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-24T10:33:00Z'))
    expect(runGroupSummary(g({ runs: 2, phases: { Succeeded: 2 }, lastStartTime: '2026-11-24T10:00:00Z' }))).toBe('t: 2 runs, 2 succeeded, last 33m ago')
    expect(runGroupSummary(g({ lastStartTime: null }))).toBe('t: 3 runs')
  })
})

describe('sortScheduledFirst details', () => {
  const mk = (name: string, extra: Partial<Chain> = {}) => ({ name, namespace: 'n', phase: '', ...extra } as Chain)
  const names = (cs: Chain[]) => cs.map(c => c.name)
  it('keeps the original order among unscheduled chains, even with next times set', () => {
    const out = sortScheduledFirst([
      mk('p1', { nextScheduledAt: '2026-11-27T01:00:00Z' }), mk('p2', { nextScheduledAt: '2026-11-26T01:00:00Z' }), mk('p3'), mk('p4'),
    ])
    expect(names(out)).toEqual(['p1', 'p2', 'p3', 'p4'])
  })
  it('keeps the original order for scheduled chains with equal or missing next times', () => {
    const t = '2026-11-26T01:00:00Z'
    expect(names(sortScheduledFirst([
      mk('a', { schedule: 's', nextScheduledAt: t }), mk('b', { schedule: 's', nextScheduledAt: t }), mk('c', { schedule: 's', nextScheduledAt: t }),
    ]))).toEqual(['a', 'b', 'c'])
    expect(names(sortScheduledFirst([
      mk('a', { schedule: 's' }), mk('b', { schedule: 's' }), mk('c', { schedule: 's' }),
    ]))).toEqual(['a', 'b', 'c'])
  })
  it('puts a scheduled chain without a next time after one with a next time', () => {
    expect(names(sortScheduledFirst([mk('none', { schedule: 's' }), mk('timed', { schedule: 's', nextScheduledAt: '2026-11-26T01:00:00Z' })]))).toEqual(['timed', 'none'])
  })
  it('puts scheduled chains before earlier unscheduled ones', () => {
    expect(names(sortScheduledFirst([mk('plain'), mk('sched', { schedule: 's' })]))).toEqual(['sched', 'plain'])
  })
  it('orders an earlier next run before a later one in either input order', () => {
    const early = mk('early', { schedule: 's', nextScheduledAt: '2026-11-26T01:00:00Z' })
    const late = mk('late', { schedule: 's', nextScheduledAt: '2026-11-27T01:00:00Z' })
    expect(names(sortScheduledFirst([early, late]))).toEqual(['early', 'late'])
    expect(names(sortScheduledFirst([late, early]))).toEqual(['early', 'late'])
  })
})

describe('nextRunClock and scheduleSummary details', () => {
  const mk = (extra: Partial<Chain> = {}) => ({ name: 'a', namespace: 'n', phase: '', ...extra } as Chain)
  it('is empty without a next run', () => {
    expect(nextRunClock(mk())).toBe('')
  })
  it('formats a 2-digit hour and minute in the chain zone, defaulting to UTC', () => {
    const utc = nextRunClock(mk({ nextScheduledAt: '2026-11-26T09:05:00Z' }))
    const fmt = (zone: string) => new Date('2026-11-26T09:05:00Z').toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZone: zone })
    expect(utc).toBe(`${fmt('UTC')} UTC`)
    expect(utc.endsWith(' UTC')).toBe(true)
    expect(nextRunClock(mk({ nextScheduledAt: '2026-11-26T09:05:00Z', timeZone: 'UTC' }))).toBe(utc)
    const tokyo = nextRunClock(mk({ nextScheduledAt: '2026-11-26T09:05:00Z', timeZone: 'Asia/Tokyo' }))
    expect(tokyo).toBe(`${fmt('Asia/Tokyo')} Asia/Tokyo`)
    expect(tokyo.endsWith(' Asia/Tokyo')).toBe(true)
  })
  it('falls back to the zone name when the zone is invalid', () => {
    expect(nextRunClock(mk({ nextScheduledAt: '2026-11-26T09:05:00Z', timeZone: 'Not/AZone' }))).toBe('Not/AZone')
  })
  it('is empty for a chain without a schedule even when a next run is set', () => {
    expect(scheduleSummary(mk({ nextScheduledAt: '2026-11-26T09:05:00Z', lastScheduledAt: '2026-11-25T09:05:00Z' }), () => 'x', () => 'y')).toBe('')
  })
  it('joins next and last with a middle dot', () => {
    const c = mk({ schedule: 's', nextScheduledAt: '2026-11-26T09:05:00Z', lastScheduledAt: '2026-11-25T09:05:00Z' })
    expect(scheduleSummary(c, () => 'in 14h', () => '3h ago')).toBe(`next in 14h (${nextRunClock(c)}) · last ran 3h ago`)
  })
  it('omits the parts that are not known', () => {
    expect(scheduleSummary(mk({ schedule: 's', lastScheduledAt: '2026-11-25T09:05:00Z' }), () => 'x', () => '3h ago')).toBe('last ran 3h ago')
    expect(scheduleSummary(mk({ schedule: 's', nextScheduledAt: '2026-11-26T09:05:00Z' }), () => 'in 1h', () => 'x')).toMatch(/^next in 1h \(.*\)$/)
    expect(scheduleSummary(mk({ schedule: 's' }), () => 'x', () => 'y')).toBe('')
    expect(scheduleSummary(mk({ schedule: 's', suspend: true, nextScheduledAt: '2026-11-26T09:05:00Z', lastScheduledAt: '2026-11-25T09:05:00Z' }), () => 'x', () => '3h ago')).toBe('suspended · last ran 3h ago')
  })
})
