import { describe, it, expect } from 'vitest'
import {
  formatWait, latestMaxReplicas, promQueueHistory, queueRangeOptions, queueWarnings, ringCovers, safeExternalUrl, shortWindow, sparkGeometry, sparkPath,
  type KnightQueue, type KnightQueueHistory, type QueueSample,
} from './queues'
import type { HistoryIndex, HistoryResponse } from './history'

function makeQueue(over: Partial<KnightQueue> = {}): KnightQueue {
  return {
    knight: 'galahad', stream: 'fleet_a_tasks', consumer: 'galahad-consumer', consumerFound: true,
    pending: 0, ackPending: 0, redelivered: 0, waiting: 2,
    delivered: { consumerSeq: 0, streamSeq: 0 }, ackFloor: { consumerSeq: 0, streamSeq: 0 },
    oldestWaitSeconds: 0, concurrency: 2, replicas: 1, readyReplicas: 1, freeSlots: 2,
    ...over,
  }
}

function sample(t: string, over: Partial<QueueSample> = {}): QueueSample {
  return { t, pending: 0, ackPending: 0, redelivered: 0, waiting: 0, replicas: 1, readyReplicas: 1, ...over }
}

describe('formatWait', () => {
  it('formats seconds, minutes and hours', () => {
    expect(formatWait(0)).toBe('—')
    expect(formatWait(undefined)).toBe('—')
    expect(formatWait(45.7)).toBe('45s')
    expect(formatWait(120)).toBe('2m 0s')
    expect(formatWait(200)).toBe('3m 20s')
    expect(formatWait(3900)).toBe('1h 5m')
  })
})

describe('queueWarnings', () => {
  it('is empty for an idle queue', () => {
    expect(queueWarnings(makeQueue(), 3)).toEqual([])
  })

  it('flags an oldest wait over the threshold', () => {
    const w = queueWarnings(makeQueue({ pending: 8, oldestWaitSeconds: 301, freeSlots: 0 }), 3, 300)
    expect(w.map(x => x.kind)).toEqual(['oldest-wait'])
  })

  it('flags saturation only when replicas are at max', () => {
    const q = makeQueue({ pending: 8, freeSlots: 0, replicas: 3, readyReplicas: 3 })
    expect(queueWarnings(q, 3).map(x => x.kind)).toEqual(['saturated'])
    expect(queueWarnings(q, 5)).toEqual([])
    expect(queueWarnings(q, undefined)).toEqual([])
  })

  it('does not flag ack-pending-only queues as saturated', () => {
    expect(queueWarnings(makeQueue({ ackPending: 2, freeSlots: 0, replicas: 1 }), 1)).toEqual([])
  })

  it('ignores knights without a consumer or with an error', () => {
    expect(queueWarnings(makeQueue({ consumerFound: false, oldestWaitSeconds: 9999 }), 1)).toEqual([])
    expect(queueWarnings(makeQueue({ error: 'x', oldestWaitSeconds: 9999 }), 1)).toEqual([])
  })
})

describe('latestMaxReplicas', () => {
  it('returns the last known max', () => {
    const h: KnightQueueHistory = {
      knight: 'a', intervalSeconds: 15, retentionSeconds: 21600, events: [],
      samples: [sample('2026-11-24T10:00:00Z', { maxReplicas: 2 }), sample('2026-11-24T10:00:15Z', { maxReplicas: 4 }), sample('2026-11-24T10:00:30Z')],
    }
    expect(latestMaxReplicas(h)).toBe(4)
    expect(latestMaxReplicas(undefined)).toBeUndefined()
  })
})

describe('safeExternalUrl', () => {
  it('only allows http(s)', () => {
    expect(safeExternalUrl('https://grafana.example/d/q?var-knight=a')).toBe('https://grafana.example/d/q?var-knight=a')
    expect(safeExternalUrl('javascript:alert(1)')).toBeUndefined()
    expect(safeExternalUrl('not a url')).toBeUndefined()
    expect(safeExternalUrl(undefined)).toBeUndefined()
  })
})

describe('sparkGeometry / sparkPath', () => {
  const samples = [
    sample('2026-11-24T10:00:00Z', { pending: 0 }),
    sample('2026-11-24T10:00:15Z', { pending: 8 }),
    sample('2026-11-24T10:00:30Z', { pending: null, replicas: 2 }),
    sample('2026-11-24T10:00:45Z', { pending: 4, replicas: 2 }),
  ]
  const events = [
    { t: '2026-11-24T10:00:20Z', direction: 'up', from: 1, to: 2, reason: 'external metric above target', source: 'hpa' },
    { t: '2026-11-24T09:00:00Z', direction: 'up', to: 1, reason: 'old', source: 'hpa' },
  ]

  it('scales each chart to its own max and keeps events in range', () => {
    const g = sparkGeometry(samples, events, 300, 30)
    expect(g.pendingMax).toBe(8)
    expect(g.replicasMax).toBe(2)
    expect(g.pending.map(p => p.x)).toEqual([0, 100, 200, 300])
    expect(g.pending[1].y).toBe(0)
    expect(g.pending[0].y).toBe(30)
    expect(g.pending[2].y).toBeNull()
    expect(g.events).toHaveLength(1)
    expect(g.events[0].x).toBeCloseTo(133.3, 1)
  })

  it('breaks the line at gaps and draws steps', () => {
    const g = sparkGeometry(samples, [], 300, 30)
    expect(sparkPath(g.pending)).toBe('M0.0,30.0L100.0,0.0M300.0,15.0')
    expect(sparkPath(g.replicas, true)).toBe('M0.0,15.0H100.0V15.0H200.0V0.0H300.0V0.0')
  })
})

describe('long-range queue history (#755)', () => {
  const resp = (query: string, points: [number, number][], knight = 'galahad'): HistoryResponse => ({
    query, unit: 'count', start: 0, end: 0, step: 900,
    series: [{ labels: { knight, table: 'a' }, points: points.map(([t, v]) => ({ t, v })) }],
  })
  const idx = (names: string[], configured = true): HistoryIndex => ({
    configured,
    queries: names.map(name => ({ name, description: '', unit: 'count', available: true })),
    limits: { maxRangeSeconds: 90 * 86400, minStepSeconds: 15, maxStepSeconds: 604800, maxPoints: 1000 },
  })
  const all = ['queue-pending', 'queue-ack-pending', 'queue-redelivered', 'knight-replicas', 'knight-ready-replicas']

  it('offers only the ring ranges without history', () => {
    expect(queueRangeOptions(null).map(o => o.key)).toEqual(['1h', '6h'])
    expect(queueRangeOptions(idx(['duration'])).map(o => o.key)).toEqual(['1h', '6h'])
  })

  it('adds the long ranges when the queue queries are listed', () => {
    expect(queueRangeOptions(idx(all)).map(o => o.key)).toEqual(['1h', '6h', '24h', '7d', '90d'])
  })

  it('builds samples from the series and derives scale events marked as derived', () => {
    const out = promQueueHistory({
      pending: resp('queue-pending', [[900, 4], [1800, 9], [2700, 2]]),
      ackPending: undefined,
      redelivered: null,
      replicas: resp('knight-replicas', [[900, 1], [1800, 3], [2700, 3]]),
      readyReplicas: resp('knight-ready-replicas', [[900, 1], [1800, 2], [2700, 3]]),
    }, [], 900)
    expect(out).toHaveLength(1)
    expect(out[0].samples.map(s => [s.pending, s.replicas, s.ackPending])).toEqual([[4, 1, null], [9, 3, null], [2, 3, null]])
    expect(out[0].events).toEqual([expect.objectContaining({ direction: 'up', from: 1, to: 3, source: 'derived' })])
  })

  it('drops samples without a replica count and does not bridge gaps', () => {
    const out = promQueueHistory({
      pending: resp('queue-pending', [[900, 4], [1800, 4], [9000, 4]]),
      ackPending: null, redelivered: null,
      replicas: resp('knight-replicas', [[900, 1], [9000, 2]]),
      readyReplicas: null,
    }, [], 900)
    expect(out[0].samples).toHaveLength(2)
    expect(out[0].events).toEqual([])
  })

  it('keeps ring events and skips derived ones where the ring covers', () => {
    const ring: KnightQueueHistory[] = [{
      knight: 'galahad', intervalSeconds: 15, retentionSeconds: 21600, grafanaUrl: 'https://g/x',
      samples: [{ t: new Date(1700 * 1000).toISOString(), pending: 1, ackPending: 0, redelivered: 0, waiting: 0, replicas: 3, readyReplicas: 3, maxReplicas: 5 }],
      events: [{ t: new Date(1750 * 1000).toISOString(), direction: 'up', from: 1, to: 3, reason: 'lag', source: 'hpa' }],
    }]
    const out = promQueueHistory({
      pending: null, ackPending: null, redelivered: null,
      replicas: resp('knight-replicas', [[900, 1], [1800, 3]]), readyReplicas: null,
    }, ring, 900)
    expect(out[0].events.map(e => e.source)).toEqual(['hpa'])
    expect(out[0].samples[0].maxReplicas).toBe(5)
    expect(out[0].grafanaUrl).toBe('https://g/x')
  })

  it('ringCovers needs samples reaching back over the range', () => {
    const now = Date.parse('2026-11-24T12:00:00Z')
    const h = (t: string): KnightQueueHistory => ({ knight: 'a', intervalSeconds: 15, retentionSeconds: 21600, events: [], samples: [{ t, pending: 0, ackPending: 0, redelivered: 0, waiting: 0, replicas: 1, readyReplicas: 1 }] })
    expect(ringCovers([], 3600, now)).toBe(false)
    expect(ringCovers([h('2026-11-24T11:55:00Z')], 3600, now)).toBe(false)
    expect(ringCovers([h('2026-11-24T10:50:00Z')], 3600, now)).toBe(true)
    expect(ringCovers([h('2026-11-24T00:00:00Z')], 86400, now)).toBe(false)
  })

  it('shortWindow uses minute steps up to an hour', () => {
    const w = shortWindow({ key: '1h', label: '1 hour', seconds: 3600 }, 1_700_000_030_000)
    expect(w.step).toBe(60)
    expect(w.to - w.from).toBe(3600)
    expect(w.start).toBe(w.from + 60)
  })
})
