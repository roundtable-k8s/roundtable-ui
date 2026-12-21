import { describe, it, expect } from 'vitest'
import { mergePodLogs, parseTimestampedLine, podColor, podLogsUrl, shortPodName, POD_COLORS } from './podLogs'

describe('podLogsUrl', () => {
  it('omits unset params', () => {
    expect(podLogsUrl('galahad')).toBe('/api/fleet/galahad/logs')
  })
  it('adds pod, container, previous and timestamps', () => {
    expect(podLogsUrl('galahad', { pod: 'galahad-a-1', container: 'knight', previous: true, timestamps: true }))
      .toBe('/api/fleet/galahad/logs?pod=galahad-a-1&container=knight&previous=true&timestamps=true')
  })
  it('drops previous=false', () => {
    expect(podLogsUrl('galahad', { pod: 'p', previous: false })).toBe('/api/fleet/galahad/logs?pod=p')
  })
})

describe('shortPodName', () => {
  it('strips the knight prefix', () => {
    expect(shortPodName('galahad-7d9f-x2k', 'Galahad')).toBe('7d9f-x2k')
    expect(shortPodName('other-1', 'galahad')).toBe('other-1')
  })
  it('keeps a pod name that does not start with the knight prefix, even when longer', () => {
    expect(shortPodName('other-long-pod-name', 'galahad')).toBe('other-long-pod-name')
  })
  it('keeps the full name when the pod is exactly the prefix', () => {
    expect(shortPodName('galahad-', 'galahad')).toBe('galahad-')
  })
})

describe('podColor', () => {
  it('cycles the palette', () => {
    expect(podColor(0)).toBe(POD_COLORS[0])
    expect(podColor(POD_COLORS.length)).toBe(POD_COLORS[0])
  })
  it('uses the exact palette, in order, so each pod keeps its colour', () => {
    expect(POD_COLORS).toEqual([
      'text-sky-400',
      'text-emerald-400',
      'text-amber-400',
      'text-fuchsia-400',
      'text-rose-400',
      'text-lime-400',
      'text-cyan-400',
      'text-orange-400',
    ])
    expect(POD_COLORS.map((_, i) => podColor(i))).toEqual(POD_COLORS)
  })
  it('wraps negative indexes into the palette', () => {
    expect(podColor(-1)).toBe(POD_COLORS[POD_COLORS.length - 1])
  })
})

describe('parseTimestampedLine', () => {
  it('splits the timestamp', () => {
    expect(parseTimestampedLine('2026-11-24T10:00:00.123456789Z hello world')).toEqual({
      ts: Date.parse('2026-11-24T10:00:00.123456789Z'),
      text: 'hello world',
    })
  })
  it('keeps lines without a timestamp', () => {
    expect(parseTimestampedLine('  at foo()')).toEqual({ ts: null, text: '  at foo()' })
  })
  it('accepts a timestamp without fractional seconds', () => {
    expect(parseTimestampedLine('2026-11-24T10:00:00Z hi')).toEqual({
      ts: Date.parse('2026-11-24T10:00:00Z'),
      text: 'hi',
    })
  })
  it('accepts numeric UTC offsets, positive and negative', () => {
    expect(parseTimestampedLine('2026-11-24T10:00:00+02:00 hi')).toEqual({
      ts: Date.parse('2026-11-24T10:00:00+02:00'),
      text: 'hi',
    })
    expect(parseTimestampedLine('2026-11-24T10:00:00.5-05:00 hi')).toEqual({
      ts: Date.parse('2026-11-24T10:00:00.5-05:00'),
      text: 'hi',
    })
  })
  it('requires the timestamp at the start of the line', () => {
    expect(parseTimestampedLine('note 2026-11-24T10:00:00Z hi')).toEqual({
      ts: null,
      text: 'note 2026-11-24T10:00:00Z hi',
    })
  })
  it('requires the space and the T separator', () => {
    expect(parseTimestampedLine('2026-11-24 10:00:00Z hi')).toEqual({ ts: null, text: '2026-11-24 10:00:00Z hi' })
    expect(parseTimestampedLine('2026-11-2410:00:00Z hi')).toEqual({ ts: null, text: '2026-11-2410:00:00Z hi' })
    expect(parseTimestampedLine('2026-11-24T10:00:00Zhi')).toEqual({ ts: null, text: '2026-11-24T10:00:00Zhi' })
  })
  it('requires seconds and a zone, and two-digit fields', () => {
    expect(parseTimestampedLine('2026-11-24T10:00 hi')).toEqual({ ts: null, text: '2026-11-24T10:00 hi' })
    expect(parseTimestampedLine('2026-11-24T10:00:00 hi')).toEqual({ ts: null, text: '2026-11-24T10:00:00 hi' })
    expect(parseTimestampedLine('2026-1-24T10:00:00Z hi')).toEqual({ ts: null, text: '2026-1-24T10:00:00Z hi' })
  })
  it('keeps an empty message after the timestamp', () => {
    expect(parseTimestampedLine('2026-11-24T10:00:00Z ')).toEqual({
      ts: Date.parse('2026-11-24T10:00:00Z'),
      text: '',
    })
  })
  it('rejects a year or offset with the wrong number of digits', () => {
    expect(parseTimestampedLine('20261-11-24T10:00:00Z hi')).toEqual({ ts: null, text: '20261-11-24T10:00:00Z hi' })
    expect(parseTimestampedLine('2026-11-24T10:00:00+02:0 hi')).toEqual({ ts: null, text: '2026-11-24T10:00:00+02:0 hi' })
    expect(parseTimestampedLine('2026-11-24T10:00:00+2:00 hi')).toEqual({ ts: null, text: '2026-11-24T10:00:00+2:00 hi' })
  })
  it('does not cut a line at a stray carriage return: the whole line is kept, untimestamped', () => {
    expect(parseTimestampedLine('2026-11-24T10:00:00Z hi\r')).toEqual({ ts: null, text: '2026-11-24T10:00:00Z hi\r' })
  })
  it('needs at least one digit after a fractional-second dot', () => {
    expect(parseTimestampedLine('2026-11-24T10:00:00.Z hi')).toEqual({ ts: null, text: '2026-11-24T10:00:00.Z hi' })
  })
  it('keeps the line when the timestamp is out of range', () => {
    expect(parseTimestampedLine('2026-13-01T10:00:00Z hi')).toEqual({
      ts: null,
      text: '2026-13-01T10:00:00Z hi',
    })
  })
})

describe('mergePodLogs', () => {
  it('interleaves pods by time and keeps continuation lines together', () => {
    const merged = mergePodLogs([
      { pod: 'a', text: '2026-11-24T10:00:01Z a1\n2026-11-24T10:00:03Z a2\n  trace\n' },
      { pod: 'b', text: '2026-11-24T10:00:02Z b1\n2026-11-24T10:00:04Z b2\n' },
    ])
    expect(merged.map((l) => `${l.pod}:${l.text}`)).toEqual(['a:a1', 'b:b1', 'a:a2', 'a:  trace', 'b:b2'])
  })
  it('skips empty lines', () => {
    expect(mergePodLogs([{ pod: 'a', text: '\n\n' }])).toEqual([])
  })
  it('keeps untimestamped lines that open a stream before every timed line', () => {
    const merged = mergePodLogs([
      { pod: 'a', text: '2026-11-24T10:00:01Z a1\n' },
      { pod: 'b', text: 'orphan\n2026-11-24T10:00:02Z b1\n' },
    ])
    expect(merged).toEqual([
      { pod: 'b', ts: null, text: 'orphan' },
      { pod: 'a', ts: Date.parse('2026-11-24T10:00:01Z'), text: 'a1' },
      { pod: 'b', ts: Date.parse('2026-11-24T10:00:02Z'), text: 'b1' },
    ])
  })
  it('keeps the input order for lines with the same time, across and within pods', () => {
    const merged = mergePodLogs([
      { pod: 'a', text: '2026-11-24T10:00:01Z a1\n2026-11-24T10:00:01Z a2\n' },
      { pod: 'b', text: '2026-11-24T10:00:01Z b1\n2026-11-24T10:00:01Z b2\n2026-11-24T10:00:01Z b3\n' },
      { pod: 'c', text: '2026-11-24T10:00:01Z c1\n' },
    ])
    expect(merged.map((l) => `${l.pod}:${l.text}`)).toEqual(['a:a1', 'a:a2', 'b:b1', 'b:b2', 'b:b3', 'c:c1'])
  })
  it('keeps input order for a long run of same-time lines in every pod', () => {
    const run = (pod: string) =>
      Array.from({ length: 12 }, (_, i) => `2026-11-24T10:00:01Z ${pod}${i}`).join('\n') + '\n'
    const merged = mergePodLogs([
      { pod: 'a', text: run('a') },
      { pod: 'b', text: run('b') },
      { pod: 'c', text: run('c') },
    ])
    expect(merged.map((l) => l.text)).toEqual([
      ...Array.from({ length: 12 }, (_, i) => `a${i}`),
      ...Array.from({ length: 12 }, (_, i) => `b${i}`),
      ...Array.from({ length: 12 }, (_, i) => `c${i}`),
    ])
  })
  it('keeps a continuation line with the time of the line before it', () => {
    const merged = mergePodLogs([
      { pod: 'a', text: '2026-11-24T10:00:05Z late\n  cont\n' },
      { pod: 'b', text: '2026-11-24T10:00:03Z early\n' },
    ])
    expect(merged.map((l) => `${l.pod}:${l.text}`)).toEqual(['b:early', 'a:late', 'a:  cont'])
  })
})
