import { describe, it, expect } from 'vitest'
import {
  applyActivityMessage,
  buildTimeline,
  elapsedMs,
  formatMs,
  initialActivityState,
  MAX_CLIENT_EVENTS,
  summarizeActivity,
  type ActivityState,
} from './activity'

const T = 't1'
const ev = (seq: number, type: string, extra: Record<string, unknown> = {}) => ({
  v: 1, type, seq, taskId: T, knight: 'Galahad', pod: 'galahad-abc', ts: `2026-11-24T10:00:${String(seq).padStart(2, '0')}.000Z`, ...extra,
})

function apply(state: ActivityState, ...msgs: unknown[]): ActivityState {
  return msgs.reduce<ActivityState>((s, m) => applyActivityMessage(s, m, T), state)
}

describe('applyActivityMessage', () => {
  it('loads the backlog, then appends live events in seq order without duplicates', () => {
    let s = apply(initialActivityState, { op: 'backlog', taskId: T, events: [ev(2, 'tool.started'), ev(1, 'task.started')] })
    expect(s.loaded).toBe(true)
    expect(s.events.map((e) => e.seq)).toEqual([1, 2])
    s = apply(s, { op: 'event', taskId: T, event: ev(3, 'tool.finished') })
    s = apply(s, { op: 'event', taskId: T, event: ev(3, 'tool.finished') })
    expect(s.events.map((e) => e.seq)).toEqual([1, 2, 3])
    // late reordered event slots into place
    s = apply(s, { op: 'event', taskId: T, event: ev(5, 'assistant.message') }, { op: 'event', taskId: T, event: ev(4, 'task.heartbeat') })
    expect(s.events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5])
  })

  it('ignores other tasks and malformed events', () => {
    const s = apply(
      initialActivityState,
      { op: 'backlog', taskId: 'other', events: [ev(1, 'task.started')] },
      { op: 'event', taskId: T, event: { type: 'tool.started' } },
      { op: 'event', taskId: T, event: { ...ev(1, 'task.started'), taskId: 'other' } },
      'garbage',
    )
    expect(s).toEqual(initialActivityState)
  })

  it('a fresh backlog replaces earlier state (re-subscribe after reconnect)', () => {
    let s = apply(initialActivityState, { op: 'backlog', taskId: T, events: [ev(1, 'task.started')] }, { op: 'gap', taskId: T, fromSeq: 2, toSeq: 3 })
    s = apply(s, { op: 'backlog', taskId: T, events: [ev(1, 'task.started'), ev(2, 'tool.started')], truncated: 0 })
    expect(s.events).toHaveLength(2)
    expect(s.serverGaps).toEqual([])
  })

  it('marks finished from the backlog flag or a task.finished event', () => {
    expect(apply(initialActivityState, { op: 'backlog', taskId: T, events: [], finished: true }).finished).toBe(true)
    const s = apply(initialActivityState, { op: 'backlog', taskId: T, events: [] }, { op: 'event', taskId: T, event: ev(1, 'task.finished') })
    expect(s.finished).toBe(true)
  })

  it('records errors', () => {
    const s = apply(initialActivityState, { op: 'error', taskId: T, error: 'too many watched tasks' })
    expect(s.error).toBe('too many watched tasks')
  })

  it('caps kept events and counts the dropped ones as truncated', () => {
    const events = Array.from({ length: MAX_CLIENT_EVENTS + 5 }, (_, i) => ev(i + 1, 'task.heartbeat'))
    const s = apply(initialActivityState, { op: 'backlog', taskId: T, events, truncated: 2 })
    expect(s.events).toHaveLength(MAX_CLIENT_EVENTS)
    expect(s.events[0].seq).toBe(6)
    expect(s.truncated).toBe(7)
  })
})

describe('buildTimeline', () => {
  it('pairs tool calls, keeps messages and skips heartbeats', () => {
    const s = apply(initialActivityState, {
      op: 'backlog', taskId: T, events: [
        ev(1, 'task.started'),
        ev(2, 'assistant.message', { preview: 'Let me look' }),
        ev(3, 'tool.started', { tool: 'Bash', toolCallId: 'c1', argsSummary: 'ls' }),
        ev(4, 'task.heartbeat', { currentTool: 'Bash' }),
        ev(5, 'tool.finished', { tool: 'Bash', toolCallId: 'c1', durationMs: 1200, isError: true, outputPreview: 'boom' }),
        ev(6, 'task.finished', { success: true }),
      ],
    })
    const items = buildTimeline(s)
    expect(items.map((i) => i.kind)).toEqual(['started', 'message', 'tool', 'finished'])
    const tool = items[2]
    expect(tool.kind === 'tool' && tool.finished?.durationMs).toBe(1200)
    expect(tool.kind === 'tool' && tool.finished?.isError).toBe(true)
  })

  it('shows a gap marker for a seq jump and a truncation marker for evicted events', () => {
    const s = apply(initialActivityState, {
      op: 'backlog', taskId: T, truncated: 10, events: [ev(11, 'assistant.message'), ev(14, 'assistant.message')],
    })
    const items = buildTimeline(s)
    expect(items[0]).toMatchObject({ kind: 'truncated', count: 10 })
    expect(items[2]).toMatchObject({ kind: 'gap', fromSeq: 12, toSeq: 13 })
  })

  it('shows a leading gap when the first events never arrived', () => {
    const s = apply(initialActivityState, { op: 'backlog', taskId: T, events: [ev(3, 'assistant.message')] })
    expect(buildTimeline(s)[0]).toMatchObject({ kind: 'gap', fromSeq: 1, toSeq: 2 })
  })

  it('shows a server gap until a later event brackets it, without double-counting', () => {
    let s = apply(initialActivityState, { op: 'backlog', taskId: T, events: [ev(1, 'task.started')] }, { op: 'gap', taskId: T, fromSeq: 2, toSeq: 4, count: 3 })
    expect(buildTimeline(s).filter((i) => i.kind === 'gap')).toEqual([{ kind: 'gap', key: 'sgap-2', fromSeq: 2, toSeq: 4 }])
    s = apply(s, { op: 'event', taskId: T, event: ev(5, 'assistant.message') })
    expect(buildTimeline(s).filter((i) => i.kind === 'gap')).toEqual([{ kind: 'gap', key: 'gap-2', fromSeq: 2, toSeq: 4 }])
  })
})

describe('summary', () => {
  it('takes the latest header values and the finished duration', () => {
    const events = [
      ev(1, 'task.started', { model: 'opus', chainName: 'c', stepName: 's', runId: 'r1' }),
      ev(2, 'task.heartbeat', { costUsd: 0.1, currentTool: 'Bash' }),
      ev(3, 'task.finished', { costUsd: 0.25, durationMs: 65_000, success: false, errorClass: 'timeout' }),
    ]
    const s = summarizeActivity(events.map((e) => ({ ...e })))
    expect(s).toMatchObject({ knight: 'Galahad', pod: 'galahad-abc', model: 'opus', runId: 'r1', costUsd: 0.25, success: false, errorClass: 'timeout' })
    expect(s.currentTool).toBeUndefined()
    expect(elapsedMs(s, Date.now())).toBe(65_000)
    expect(formatMs(65_000)).toBe('1m 5s')
  })

  it('computes elapsed from the start time while running', () => {
    const now = Date.parse('2026-11-24T10:00:31.000Z')
    expect(elapsedMs({ startedAt: '2026-11-24T10:00:01.000Z' }, now)).toBe(30_000)
    expect(formatMs(850)).toBe('850ms')
    expect(formatMs(4200)).toBe('4.2s')
    expect(formatMs(undefined)).toBe('—')
  })
})

describe('initialActivityState', () => {
  it('starts empty, unloaded and error-free', () => {
    expect(initialActivityState).toStrictEqual({
      events: [], truncated: 0, serverGaps: [], finished: false, loaded: false, error: null,
    })
  })
})

describe('wire validation', () => {
  const fn = Object.assign(() => undefined, { type: 'task.started', seq: 1 })
  const eventState = (event: unknown) => apply(initialActivityState, { op: 'event', taskId: T, event })

  it('ignores a message that is null, an array or a function, even when it carries op and taskId', () => {
    const asArray = Object.assign([], { op: 'backlog', taskId: T, events: [] })
    const asFn = Object.assign(() => undefined, { op: 'backlog', taskId: T, events: [] })
    for (const m of [null, asArray, asFn, 'str', 5, { taskId: T }, { op: 5, taskId: T }]) {
      expect(applyActivityMessage(initialActivityState, m, T)).toBe(initialActivityState)
    }
  })

  it('drops events that are null, arrays or functions', () => {
    const arr = Object.assign([], { type: 'task.started', seq: 1 })
    for (const e of [null, arr, fn, 'str', 5]) {
      expect(eventState(e)).toBe(initialActivityState)
    }
  })

  it('drops events whose type is missing, empty or not a string', () => {
    for (const type of [undefined, '', 5, null]) {
      expect(eventState({ type, seq: 1, taskId: T })).toBe(initialActivityState)
    }
  })

  it('drops events whose seq is missing, not a number or not finite', () => {
    for (const seq of [undefined, '5', NaN, Infinity, null]) {
      expect(eventState({ type: 'task.started', seq, taskId: T })).toBe(initialActivityState)
    }
  })

  it('accepts events without a taskId, with an empty or non-string one, and stamps the subscribed task', () => {
    for (const taskId of [undefined, '', 5, T]) {
      const s = eventState({ type: 'task.started', seq: 1, taskId })
      expect(s.events).toEqual([{ type: 'task.started', seq: 1, taskId: T }])
    }
  })

  it('drops events that name another task', () => {
    expect(eventState({ type: 'task.started', seq: 1, taskId: 'other' })).toBe(initialActivityState)
  })

  it('skips invalid entries in a backlog and keeps the valid ones', () => {
    const s = apply(initialActivityState, {
      op: 'backlog', taskId: T, events: [null, { type: 'x' }, ev(2, 'task.heartbeat'), 'junk'],
    })
    expect(s.events.map((e) => e.seq)).toEqual([2])
  })

  it('treats a backlog without an events array as empty', () => {
    expect(apply(initialActivityState, { op: 'backlog', taskId: T }).events).toEqual([])
    expect(apply(initialActivityState, { op: 'backlog', taskId: T, events: 'nope' }).events).toEqual([])
  })
})

describe('message routing', () => {
  it('accepts an error without a taskId and ignores one for another task', () => {
    expect(apply(initialActivityState, { op: 'error', error: 'boom' }).error).toBe('boom')
    expect(apply(initialActivityState, { op: 'error', taskId: '', error: 'boom' }).error).toBe('boom')
    expect(apply(initialActivityState, { op: 'error', taskId: 'other', error: 'boom' })).toBe(initialActivityState)
  })

  it('ignores non-error messages that carry no taskId', () => {
    for (const m of [
      { op: 'backlog', events: [ev(1, 'task.started')] },
      { op: 'event', event: ev(1, 'task.started') },
      { op: 'gap', fromSeq: 1, toSeq: 2 },
    ]) {
      expect(applyActivityMessage(initialActivityState, m, T)).toBe(initialActivityState)
    }
  })

  it('uses a default text for an error without a usable message', () => {
    for (const error of [undefined, '', 5]) {
      expect(apply(initialActivityState, { op: 'error', taskId: T, error }).error).toBe('activity stream error')
    }
  })

  it('leaves state untouched for ops it does not handle', () => {
    const s = apply(initialActivityState, { op: 'backlog', taskId: T, events: [ev(1, 'task.started')] })
    expect(applyActivityMessage(s, { op: 'unsubscribed', taskId: T }, T)).toBe(s)
    expect(applyActivityMessage(s, { op: 'mystery', taskId: T }, T)).toBe(s)
  })
})

describe('backlog', () => {
  it('takes truncated only when it is a positive number', () => {
    const t = (truncated: unknown) => apply(initialActivityState, { op: 'backlog', taskId: T, events: [], truncated }).truncated
    expect(t(10)).toBe(10)
    expect(t(0)).toBe(0)
    expect(t(-5)).toBe(0)
    expect(t('5')).toBe(0)
    expect(t(undefined)).toBe(0)
  })

  it('is finished only with the flag or a task.finished event', () => {
    const f = (events: unknown[], finished?: unknown) =>
      apply(initialActivityState, { op: 'backlog', taskId: T, events, finished }).finished
    expect(f([])).toBe(false)
    expect(f([ev(1, 'task.started')])).toBe(false)
    expect(f([ev(1, 'task.started'), ev(2, 'task.finished')])).toBe(true)
    expect(f([ev(1, 'task.started')], true)).toBe(true)
    expect(f([ev(1, 'task.started')], 'yes')).toBe(false)
  })

  it('resets error and gaps and marks the stream loaded', () => {
    let s = apply(initialActivityState, { op: 'error', taskId: T, error: 'x' })
    s = apply(s, { op: 'backlog', taskId: T, events: [] })
    expect(s.error).toBeNull()
    expect(s.loaded).toBe(true)
  })
})

describe('live events', () => {
  const backlog = (...events: unknown[]) => apply(initialActivityState, { op: 'backlog', taskId: T, events })
  const live = (s: ActivityState, e: unknown) => apply(s, { op: 'event', taskId: T, event: e })

  it('slots a late event into the middle and the front in seq order', () => {
    let s = backlog(ev(1, 'task.started'), ev(5, 'assistant.message'), ev(6, 'assistant.message'))
    s = live(s, ev(3, 'assistant.message'))
    expect(s.events.map((e) => e.seq)).toEqual([1, 3, 5, 6])
    s = live(backlog(ev(3, 'assistant.message'), ev(4, 'assistant.message')), ev(1, 'task.started'))
    expect(s.events.map((e) => e.seq)).toEqual([1, 3, 4])
  })

  it('returns the same state for a duplicate event', () => {
    const s = backlog(ev(1, 'task.started'), ev(2, 'tool.started'))
    expect(live(s, ev(2, 'tool.started'))).toBe(s)
    expect(live(s, ev(1, 'task.started'))).toBe(s)
  })

  it('becomes finished only on task.finished and stays finished', () => {
    let s = backlog(ev(1, 'task.started'))
    s = live(s, ev(2, 'assistant.message'))
    expect(s.finished).toBe(false)
    s = live(s, ev(3, 'task.finished'))
    expect(s.finished).toBe(true)
    s = live(s, ev(4, 'assistant.message'))
    expect(s.finished).toBe(true)
  })

  it('keeps a server gap until an event past it arrives', () => {
    let s = apply(backlog(ev(1, 'task.started')), { op: 'gap', taskId: T, fromSeq: 2, toSeq: 4 })
    s = live(s, ev(3, 'assistant.message'))
    expect(s.serverGaps).toEqual([{ fromSeq: 2, toSeq: 4 }])
    s = live(s, ev(4, 'assistant.message'))
    expect(s.serverGaps).toEqual([{ fromSeq: 2, toSeq: 4 }])
    s = live(s, ev(5, 'assistant.message'))
    expect(s.serverGaps).toEqual([])
  })

  it('caps events appended live', () => {
    const s = apply(
      initialActivityState,
      { op: 'backlog', taskId: T, events: Array.from({ length: MAX_CLIENT_EVENTS }, (_, i) => ev(i + 1, 'task.heartbeat')) },
      { op: 'event', taskId: T, event: ev(MAX_CLIENT_EVENTS + 1, 'task.heartbeat') },
    )
    expect(s.events).toHaveLength(MAX_CLIENT_EVENTS)
    expect(s.events[0].seq).toBe(2)
    expect(s.truncated).toBe(1)
  })

  it('keeps exactly MAX_CLIENT_EVENTS without truncating', () => {
    const s = backlog(...Array.from({ length: MAX_CLIENT_EVENTS }, (_, i) => ev(i + 1, 'task.heartbeat')))
    expect(s.events).toHaveLength(MAX_CLIENT_EVENTS)
    expect(s.truncated).toBe(0)
  })
})

describe('gap messages', () => {
  const gap = (fromSeq: unknown, toSeq: unknown) =>
    apply(initialActivityState, { op: 'gap', taskId: T, fromSeq, toSeq }).serverGaps
  it('records valid gaps, including a single-seq gap', () => {
    expect(gap(2, 5)).toEqual([{ fromSeq: 2, toSeq: 5 }])
    expect(gap(3, 3)).toEqual([{ fromSeq: 3, toSeq: 3 }])
    expect(gap('2', '5')).toEqual([{ fromSeq: 2, toSeq: 5 }])
  })
  it('ignores gaps that are not finite or run backwards', () => {
    expect(gap('x', 5)).toEqual([])
    expect(gap(2, 'x')).toEqual([])
    expect(gap(undefined, undefined)).toEqual([])
    expect(gap(2, Infinity)).toEqual([])
    expect(gap(Infinity, 5)).toEqual([])
    expect(gap(5, 3)).toEqual([])
  })
})

describe('buildTimeline details', () => {
  const tl = (...events: unknown[]) => buildTimeline(apply(initialActivityState, { op: 'backlog', taskId: T, events }))

  it('uses stable keys for markers and events', () => {
    const s = apply(initialActivityState, { op: 'backlog', taskId: T, truncated: 4, events: [ev(5, 'assistant.message'), ev(8, 'assistant.message')] })
    expect(buildTimeline(s).map((i) => i.key)).toEqual(['truncated', 'seq-5', 'gap-6', 'seq-8'])
    expect(tl(ev(3, 'assistant.message')).map((i) => i.key)).toEqual(['gap-1', 'seq-3'])
  })

  it('has no leading marker when the stream starts at seq 1 or is empty', () => {
    expect(tl(ev(1, 'task.started')).map((i) => i.kind)).toEqual(['started'])
    expect(tl()).toEqual([])
  })

  it('names a tool call "tool" when the event has no tool name', () => {
    const items = tl(ev(1, 'tool.started', { toolCallId: 'a' }), ev(2, 'tool.started', { tool: 'Bash', toolCallId: 'b' }))
    expect(items.map((i) => i.kind === 'tool' && i.tool)).toEqual(['tool', 'Bash'])
  })

  it('shows a tool.finished with no matching start as its own tool item', () => {
    const items = tl(
      ev(1, 'tool.finished', { toolCallId: 'x' }),
      ev(2, 'tool.finished', { tool: 'Bash' }),
    )
    expect(items).toMatchObject([
      { kind: 'tool', key: 'seq-1', tool: 'tool', toolCallId: 'x', finished: { seq: 1 } },
      { kind: 'tool', key: 'seq-2', tool: 'Bash', finished: { seq: 2 } },
    ])
    expect(items[0]).not.toHaveProperty('started')
  })

  it('pairs each call with its own start and shows a repeated finish as an orphan', () => {
    const items = tl(
      ev(1, 'tool.started', { tool: 'A', toolCallId: 'a' }),
      ev(2, 'tool.started', { tool: 'B', toolCallId: 'b' }),
      ev(3, 'tool.finished', { tool: 'A', toolCallId: 'a' }),
      ev(4, 'tool.finished', { tool: 'A', toolCallId: 'a' }),
      ev(5, 'tool.finished', { tool: 'B', toolCallId: 'b' }),
    )
    expect(items).toHaveLength(3)
    expect(items[0]).toMatchObject({ tool: 'A', started: { seq: 1 }, finished: { seq: 3 } })
    expect(items[1]).toMatchObject({ tool: 'B', started: { seq: 2 }, finished: { seq: 5 } })
    expect(items[2]).toMatchObject({ key: 'seq-4', tool: 'A', finished: { seq: 4 } })
    expect(items[2]).not.toHaveProperty('started')
  })

  it('does not pair tool events without a toolCallId', () => {
    const items = tl(ev(1, 'tool.started', { tool: 'A' }), ev(2, 'tool.finished', { tool: 'A' }))
    expect(items).toHaveLength(2)
    expect(items[0]).not.toHaveProperty('finished')
  })

  it('ignores unknown event types', () => {
    expect(tl(ev(1, 'task.started'), ev(2, 'mystery')).map((i) => i.kind)).toEqual(['started'])
  })

  describe('server gaps', () => {
    const withGap = (events: unknown[], fromSeq: number, toSeq: number) =>
      buildTimeline(apply(
        apply(initialActivityState, { op: 'backlog', taskId: T, events }),
        { op: 'gap', taskId: T, fromSeq, toSeq },
      )).filter((i) => i.kind === 'gap')

    it('shows a server gap when there are no events at all', () => {
      expect(withGap([], 0, 2)).toEqual([{ kind: 'gap', key: 'sgap-0', fromSeq: 0, toSeq: 2 }])
    })
    it('shows a server gap only when it starts after the last event', () => {
      const events = [ev(1, 'task.started'), ev(2, 'assistant.message'), ev(3, 'assistant.message')]
      expect(withGap(events, 3, 5)).toEqual([])
      expect(withGap(events, 4, 5)).toEqual([{ kind: 'gap', key: 'sgap-4', fromSeq: 4, toSeq: 5 }])
    })
  })
})

describe('summarizeActivity details', () => {
  it('ignores empty and non-string header fields', () => {
    const s = summarizeActivity([
      { type: 'task.started', seq: 1, taskId: T, knight: 'Galahad', model: 'opus' },
      { type: 'assistant.message', seq: 2, taskId: T, knight: '', model: 5 as unknown as string },
    ])
    expect(s.knight).toBe('Galahad')
    expect(s.model).toBe('opus')
  })

  it('takes startedAt from task.started even after an earlier event, and keeps the first otherwise', () => {
    const a = '2026-11-24T10:00:01.000Z'
    const b = '2026-11-24T10:00:02.000Z'
    const c = '2026-11-24T10:00:03.000Z'
    expect(summarizeActivity([
      { type: 'task.heartbeat', seq: 1, taskId: T, ts: a },
      { type: 'task.started', seq: 2, taskId: T, ts: b },
      { type: 'task.heartbeat', seq: 3, taskId: T, ts: c },
    ]).startedAt).toBe(b)
    expect(summarizeActivity([
      { type: 'task.heartbeat', seq: 1, taskId: T, ts: a },
      { type: 'task.heartbeat', seq: 2, taskId: T, ts: b },
    ]).startedAt).toBe(a)
    expect(summarizeActivity([{ type: 'task.heartbeat', seq: 1, taskId: T }]).startedAt).toBeUndefined()
    expect(summarizeActivity([
      { type: 'task.started', seq: 1, taskId: T },
      { type: 'task.heartbeat', seq: 2, taskId: T, ts: b },
    ]).startedAt).toBe(b)
  })

  it('keeps earlier counters when a later heartbeat omits them, and accepts zero', () => {
    const s = summarizeActivity([
      { type: 'task.heartbeat', seq: 1, taskId: T, costUsd: 0.5, turns: 3, inputTokens: 100, outputTokens: 50 },
      { type: 'task.heartbeat', seq: 2, taskId: T },
    ])
    expect(s).toMatchObject({ costUsd: 0.5, turns: 3, inputTokens: 100, outputTokens: 50 })
    const z = summarizeActivity([
      { type: 'task.heartbeat', seq: 1, taskId: T, costUsd: 1, turns: 2, inputTokens: 3, outputTokens: 4 },
      { type: 'task.heartbeat', seq: 2, taskId: T, costUsd: 0, turns: 0, inputTokens: 0, outputTokens: 0 },
    ])
    expect(z).toMatchObject({ costUsd: 0, turns: 0, inputTokens: 0, outputTokens: 0 })
  })

  it('ignores non-numeric counters', () => {
    const s = summarizeActivity([
      { type: 'task.heartbeat', seq: 1, taskId: T, costUsd: '1', turns: '2', inputTokens: '3', outputTokens: '4' } as unknown as never,
    ])
    expect(s.costUsd).toBeUndefined()
    expect(s.turns).toBeUndefined()
    expect(s.inputTokens).toBeUndefined()
    expect(s.outputTokens).toBeUndefined()
  })

  it('only heartbeat and finished events feed the counters', () => {
    const s = summarizeActivity([
      { type: 'assistant.message', seq: 1, taskId: T, costUsd: 9, turns: 9, inputTokens: 9, outputTokens: 9 },
      { type: 'task.finished', seq: 2, taskId: T, turns: 4 },
    ])
    expect(s.costUsd).toBeUndefined()
    expect(s.inputTokens).toBeUndefined()
    expect(s.outputTokens).toBeUndefined()
    expect(s.turns).toBe(4)
  })

  it('tracks the current tool from heartbeats only, and clears it when the heartbeat has none', () => {
    const hb = (seq: number, currentTool?: string) => ({ type: 'task.heartbeat', seq, taskId: T, currentTool })
    expect(summarizeActivity([hb(1, 'Bash')]).currentTool).toBe('Bash')
    expect(summarizeActivity([hb(1, 'Bash'), { type: 'tool.started', seq: 2, taskId: T }]).currentTool).toBe('Bash')
    expect(summarizeActivity([hb(1, 'Bash'), hb(2)]).currentTool).toBeUndefined()
    expect(summarizeActivity([hb(1, 'Bash'), hb(2, '')]).currentTool).toBeUndefined()
  })

  it('does not treat other events as finished', () => {
    const s = summarizeActivity([
      { type: 'task.heartbeat', seq: 1, taskId: T, ts: '2026-11-24T10:00:01.000Z', currentTool: 'Bash', durationMs: 5, success: true, errorClass: 'x' },
    ])
    expect(s.finishedAt).toBeUndefined()
    expect(s.currentTool).toBe('Bash')
    expect(s.durationMs).toBeUndefined()
    expect(s.success).toBeUndefined()
    expect(s.errorClass).toBeUndefined()
  })

  it('a finished event without optional fields adds nothing for them', () => {
    expect(summarizeActivity([{ type: 'task.finished', seq: 1, taskId: T, ts: '2026-11-24T10:00:01.000Z' }])).toStrictEqual({
      startedAt: '2026-11-24T10:00:01.000Z',
      finishedAt: '2026-11-24T10:00:01.000Z',
      currentTool: undefined,
    })
  })

  it('records success and errorClass from task.finished', () => {
    const s = summarizeActivity([{ type: 'task.finished', seq: 1, taskId: T, success: true, errorClass: 'timeout', durationMs: 0 }])
    expect(s).toMatchObject({ success: true, errorClass: 'timeout', durationMs: 0 })
    expect(summarizeActivity([{ type: 'task.finished', seq: 1, taskId: T, success: 'yes' } as unknown as never]).success).toBeUndefined()
  })
})

describe('elapsedMs details', () => {
  const now = Date.parse('2026-11-24T10:01:00.000Z')
  it('is null without a usable start time', () => {
    expect(elapsedMs({}, now)).toBeNull()
    expect(elapsedMs({ startedAt: 'garbage' }, now)).toBeNull()
  })
  it('runs to finishedAt when known, to now when it is unparsable, and never goes negative', () => {
    const startedAt = '2026-11-24T10:00:00.000Z'
    expect(elapsedMs({ startedAt, finishedAt: '2026-11-24T10:00:10.000Z' }, now)).toBe(10_000)
    expect(elapsedMs({ startedAt, finishedAt: 'garbage' }, now)).toBe(60_000)
    expect(elapsedMs({ startedAt: '2026-11-24T10:02:00.000Z' }, now)).toBe(0)
  })
  it('prefers a known duration, including zero', () => {
    expect(elapsedMs({ durationMs: 0, startedAt: '2026-11-24T10:00:00.000Z' }, now)).toBe(0)
  })
})
