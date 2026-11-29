import { test, expect } from 'vitest'
import { compareBaseline, formatBaseline, parseBaseline, toEntries, updateBaseline } from './baseline.mjs'

const f = (story, width, rule, msg = 'm') => ({ story, width, rule, msg })
const e = (story, width, rule) => ({ story, width, rule })

test('a failure in the baseline is known, not fresh', () => {
  const r = compareBaseline([f('a', 1280, 'contrast')], [e('a', 1280, 'contrast')])
  expect(r.fresh.length).toBe(0)
  expect(r.known.length).toBe(1)
  expect(r.remaining).toBe(1)
})

test('a failure not in the baseline is fresh, whatever the story, width or rule', () => {
  const base = [e('a', 1280, 'contrast')]
  expect(compareBaseline([f('b', 1280, 'contrast')], base).fresh.length).toBe(1)
  expect(compareBaseline([f('a', 360, 'contrast')], base).fresh.length).toBe(1)
  expect(compareBaseline([f('a', 1280, 'no-overlap')], base).fresh.length).toBe(1)
})

test('several messages of one baselined story, width and rule are all known', () => {
  const r = compareBaseline([f('a', 360, 'contrast', 'x'), f('a', 360, 'contrast', 'y')], [e('a', 360, 'contrast')])
  expect(r.known.length).toBe(2)
  expect(r.remaining).toBe(1)
})

test('a baseline entry that no longer fails is reported as fixed', () => {
  const r = compareBaseline([], [e('a', 1280, 'contrast'), e('b', 360, 'renders')])
  expect(r.fixed.map((x) => x.story)).toEqual(['a', 'b'])
  expect(r.remaining).toBe(0)
})

test('a partial run (filter) does not call unchecked entries fixed', () => {
  const r = compareBaseline([], [e('a', 1280, 'contrast')], { complete: false })
  expect(r.fixed.length).toBe(0)
})

test('updateBaseline drops fixed entries and never adds new failures by default', () => {
  const base = [e('a', 1280, 'contrast'), e('b', 1280, 'contrast')]
  const failures = [f('b', 1280, 'contrast'), f('c', 1280, 'contrast')]
  expect(updateBaseline(failures, base)).toEqual([e('b', 1280, 'contrast')])
})

test('updateBaseline with addNew records new failures (initial baseline only)', () => {
  const out = updateBaseline([f('c', 360, 'renders'), f('c', 360, 'renders', 'again')], [], { addNew: true })
  expect(out).toEqual([e('c', 360, 'renders')])
})

test('toEntries collapses duplicates and sorts', () => {
  const out = toEntries([f('b', 1280, 'x'), f('a', 360, 'x'), f('a', 360, 'x', 'other')])
  expect(out.map((x) => `${x.story}@${x.width}`)).toEqual(['a@360', 'b@1280'])
})

test('format and parse round trip; malformed files throw', () => {
  const entries = [e('a', 360, 'contrast')]
  expect(parseBaseline(formatBaseline(entries))).toEqual(entries)
  expect(() => parseBaseline('{}')).toThrow()
  expect(() => parseBaseline('{"entries":[{"story":"a","width":"360","rule":"x"}]}')).toThrow()
})
