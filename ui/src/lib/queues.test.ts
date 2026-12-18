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

describe('queues mutation survivors (#908)', () => {
  type Pts = [number, number][]
  const series = (knight: string | null, points: Pts) => ({
    labels: knight == null ? {} : { knight },
    points: points.map(([t, v]) => ({ t, v })),
  })
  const response = (query: string, ...s: ReturnType<typeof series>[]): HistoryResponse =>
    ({ query, unit: 'count', start: 0, end: 0, step: 300, series: s }) as HistoryResponse
  const noProm = { pending: null, ackPending: null, redelivered: null, replicas: null, readyReplicas: null }
  const iso = (sec: number) => new Date(sec * 1000).toISOString()
  const ringOf = (firstSec: number, events: KnightQueueHistory['events'] = []): KnightQueueHistory[] => [{
    knight: 'a', intervalSeconds: 15, retentionSeconds: 21600, events, grafanaUrl: undefined,
    samples: [sample(iso(firstSec))],
  }]

  describe('queueWarnings', () => {
    it('does not warn at exactly the threshold and words the detail', () => {
      expect(queueWarnings(makeQueue({ oldestWaitSeconds: 300 }), 3, 300)).toEqual([])
      const w = queueWarnings(makeQueue({ oldestWaitSeconds: 301 }), 3, 300)
      expect(w[0].detail).toBe('Oldest task has waited longer than 5m 0s')
      expect(w[0].label).toBe('Waiting 5m 1s')
    })

    it('needs no free slots for saturation and words the detail', () => {
      const free = makeQueue({ pending: 4, freeSlots: 1, replicas: 3 })
      expect(queueWarnings(free, 3)).toEqual([])
      const w = queueWarnings(makeQueue({ pending: 4, freeSlots: 0, replicas: 3 }), 3)
      expect(w[0].label).toBe('At max replicas')
      expect(w[0].detail).toBe('4 pending, no free slots and 3/3 replicas')
    })
  })

  it('safeExternalUrl allows plain http', () => {
    expect(safeExternalUrl('http://grafana.example/d')).toBe('http://grafana.example/d')
    expect(safeExternalUrl('ftp://grafana.example/d')).toBeUndefined()
  })

  describe('sparkGeometry', () => {
    it('puts a single sample at the right edge', () => {
      const g = sparkGeometry([sample('2026-11-24T10:00:00Z', { pending: 2 })], [], 300, 30)
      expect(g.pending[0].x).toBe(300)
      expect(g.replicas[0].x).toBe(300)
    })

    it('keeps events at both ends of the time axis and drops those after it', () => {
      const samples = [sample('2026-11-24T10:00:00Z'), sample('2026-11-24T10:00:30Z')]
      const ev = (t: string) => ({ t, direction: 'up', to: 2, reason: 'r', source: 'hpa' })
      const g = sparkGeometry(samples, [ev('2026-11-24T10:00:00Z'), ev('2026-11-24T10:00:30Z'), ev('2026-11-24T10:00:31Z')], 300, 30)
      expect(g.events.map(e => e.x)).toEqual([0, 300])
    })
  })

  describe('queueRangeOptions', () => {
    const index = (names: string[]): HistoryIndex => ({
      configured: true,
      queries: names.map(name => ({ name, description: '', unit: 'count', available: true })),
      limits: { maxRangeSeconds: 30 * 86400, minStepSeconds: 15, maxStepSeconds: 604800, maxPoints: 1000 },
    })
    it('needs every queue query, not just some', () => {
      expect(queueRangeOptions(index(['queue-pending', 'knight-replicas'])).map(o => o.key)).toEqual(['1h', '6h'])
      const all = ['queue-pending', 'queue-ack-pending', 'queue-redelivered', 'knight-replicas', 'knight-ready-replicas']
      expect(queueRangeOptions(index(all)).map(o => o.key)).toEqual(['1h', '6h', '24h', '7d', '30d'])
    })
  })

  describe('shortWindow', () => {
    const now = 1_700_000_030_000
    const hour = { key: '1h', label: '1 hour', seconds: 3600 }
    const six = { key: '6h', label: '6 hours', seconds: 21600 }
    const lim = (minStepSeconds: number, maxStepSeconds: number) => ({ maxRangeSeconds: 1, minStepSeconds, maxStepSeconds, maxPoints: 1000 })

    it('aligns the end to the step after now', () => {
      expect(shortWindow(hour, now)).toEqual({ start: 1_700_000_040 - 3600 + 60, end: 1_700_000_040, step: 60, from: 1_700_000_040 - 3600, to: 1_700_000_040 })
      expect(shortWindow(six, now)).toEqual({ start: 1_700_000_100 - 21600 + 300, end: 1_700_000_100, step: 300, from: 1_700_000_100 - 21600, to: 1_700_000_100 })
    })

    it('clamps the step to the server limits', () => {
      expect(shortWindow(hour, now, lim(120, 600)).step).toBe(120)
      expect(shortWindow(hour, now, lim(15, 30)).step).toBe(30)
      expect(shortWindow(hour, now, lim(15, 600)).step).toBe(60)
    })
  })

  describe('ringCovers', () => {
    const now = Date.parse('2026-11-24T12:00:00Z')
    const at = (t: string, knight = 'a'): KnightQueueHistory => ({ knight, intervalSeconds: 15, retentionSeconds: 21600, events: [], samples: [sample(t)] })
    const empty: KnightQueueHistory = { knight: 'e', intervalSeconds: 15, retentionSeconds: 21600, events: [], samples: [] }

    it('never covers a range longer than the ring', () => {
      expect(ringCovers([at('2026-11-21T12:00:00Z')], 86400, now)).toBe(false)
      expect(ringCovers([at('2026-11-24T06:00:00Z')], 21600, now)).toBe(true)
    })

    it('ignores knights without samples', () => {
      expect(ringCovers([empty], 3600, now)).toBe(false)
      expect(ringCovers([empty, at('2026-11-24T10:00:00Z')], 3600, now)).toBe(true)
    })

    it('uses the oldest sample over all knights', () => {
      expect(ringCovers([at('2026-11-24T11:59:00Z'), at('2026-11-24T10:00:00Z', 'b')], 3600, now)).toBe(true)
    })

    it('covers from 90% of the range, inclusive', () => {
      expect(ringCovers([at(new Date(now - 3_240_000).toISOString())], 3600, now)).toBe(true)
      expect(ringCovers([at(new Date(now - 3_239_000).toISOString())], 3600, now)).toBe(false)
    })
  })

  describe('promQueueHistory', () => {
    it('sorts knights by name and samples by time numerically', () => {
      const out = promQueueHistory({
        ...noProm,
        replicas: response('knight-replicas', series('zeta', [[900, 1]]), series('alpha', [[9000, 1], [900, 1], [1800, 1]])),
      }, [], 900)
      expect(out.map(h => h.knight)).toEqual(['alpha', 'zeta'])
      expect(out[0].samples.map(s => s.t)).toEqual([iso(900), iso(1800), iso(9000)])
    })

    it('copies redelivered and ready replicas, defaulting when absent', () => {
      const out = promQueueHistory({
        ...noProm,
        redelivered: response('queue-redelivered', series('a', [[900, 3]])),
        readyReplicas: response('knight-ready-replicas', series('a', [[900, 2]])),
        replicas: response('knight-replicas', series('a', [[900, 2], [1800, 2]])),
      }, [], 900)
      expect(out[0].samples[0].redelivered).toBe(3)
      expect(out[0].samples[0].readyReplicas).toBe(2)
      expect(out[0].samples[1].redelivered).toBeNull()
      expect(out[0].samples[1].readyReplicas).toBe(0)
    })

    it('adds maxReplicas only when the ring knows it', () => {
      const prom = { ...noProm, replicas: response('knight-replicas', series('a', [[900, 1]])) }
      expect('maxReplicas' in promQueueHistory(prom, [], 900)[0].samples[0]).toBe(false)
      const ring = ringOf(5000)
      ring[0].samples[0].maxReplicas = 4
      expect(promQueueHistory(prom, ring, 900)[0].samples[0].maxReplicas).toBe(4)
    })

    it('skips series without labels, without a knight label or without points, and knights without replicas', () => {
      const out = promQueueHistory({
        ...noProm,
        pending: response('queue-pending', series('b', [[900, 5]]), { points: [{ t: 900, v: 1 }] } as never, series(null, [[900, 1]])),
        replicas: response('knight-replicas', { labels: { knight: 'a' } } as never, series(null, [[900, 1]]), { points: [{ t: 900, v: 1 }] } as never),
      }, [], 900)
      expect(out).toEqual([])
    })

    it('reports the span of the samples as retention', () => {
      const out = promQueueHistory({ ...noProm, replicas: response('knight-replicas', series('a', [[600, 1], [1800, 1]])) }, [], 600)
      expect(out[0].intervalSeconds).toBe(600)
      expect(out[0].retentionSeconds).toBe(1200)
    })

    it('derives up and down events outside the ring, in time order with ring events', () => {
      const ringEvent = { t: iso(2000), direction: 'up', from: 1, to: 2, reason: 'lag', source: 'hpa' }
      const out = promQueueHistory({
        ...noProm,
        replicas: response('knight-replicas', series('a', [[600, 1], [900, 3], [1200, 1], [1800, 1]])),
      }, ringOf(1800, [ringEvent]), 300)
      expect(out[0].events.map(e => [e.t, e.direction, e.from, e.to, e.source])).toEqual([
        [iso(900), 'up', 1, 3, 'derived'],
        [iso(1200), 'down', 3, 1, 'derived'],
        [iso(2000), 'up', 1, 2, 'hpa'],
      ])
      expect(out[0].events[0].reason).toBe('replica count changed (derived from the replica series)')
    })

    it('keeps ring events from the first sample on, and only those', () => {
      const ev = (t: number) => ({ t: iso(t), direction: 'up', to: 2, reason: 'r', source: 'hpa' })
      const out = promQueueHistory({
        ...noProm,
        replicas: response('knight-replicas', series('a', [[900, 1], [1800, 1]])),
      }, ringOf(1800, [ev(899), ev(900), ev(1000)]), 900)
      expect(out[0].events.map(e => e.t)).toEqual([iso(900), iso(1000)])
    })

    it('derives across a gap of 1.5 steps but not more, and not at the ring start', () => {
      const prom = (t: number) => ({ ...noProm, replicas: response('knight-replicas', series('a', [[1000, 1], [t, 2]])) })
      expect(promQueueHistory(prom(1000 + 1350), [], 900)[0].events).toHaveLength(1)
      expect(promQueueHistory(prom(1000 + 1351), [], 900)[0].events).toEqual([])
      expect(promQueueHistory(prom(1500), ringOf(1500), 900)[0].events).toEqual([])
      expect(promQueueHistory(prom(1500), ringOf(1501), 900)[0].events).toHaveLength(1)
    })
  })
})
