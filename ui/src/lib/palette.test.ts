import { describe, it, expect } from 'vitest'
import { buildEntries, rank, type PaletteEntry } from './palette'

const entries = buildEntries({
  pages: [{ path: '/fleet', label: 'Fleet' }, { path: '/chains', label: 'Chains' }],
  knights: [{ name: 'galahad', namespace: 'rt', domain: 'security' }, { name: 'bors', namespace: 'rt', domain: 'galaxy' }],
  chains: [{ name: 'nightly-galahad', namespace: 'rt', phase: 'Running' }],
  schedules: [{ name: 'gal-sched', namespace: 'rt' }],
  missions: [{ name: 'm1', namespace: 'rt' }],
  triggers: [{ name: 'hook', namespace: 'rt' }],
})

describe('palette', () => {
  it('builds deep links', () => {
    const to = (k: string) => entries.find(e => e.kind === k)!.to
    expect(to('knight')).toBe('/fleet?knight=galahad')
    expect(to('chain')).toBe('/chains?chain=nightly-galahad')
    expect(to('schedule')).toBe('/schedules/rt/gal-sched')
    expect(to('mission')).toBe('/missions/m1')
    expect(to('trigger')).toBe('/triggers/rt/hook')
  })
  it('shows pages for an empty query', () => {
    expect(rank(entries, '  ').map(e => e.label)).toEqual(['Fleet', 'Chains'])
  })
  it('ranks word-start and name matches before substring and sub-text, stably', () => {
    expect(rank(entries, 'gal').map(e => e.label)).toEqual(['galahad', 'nightly-galahad', 'gal-sched', 'bors'])
  })
  it('is case-insensitive and returns nothing without a match', () => {
    expect(rank(entries, 'GALAHAD')[0].label).toBe('galahad')
    expect(rank(entries, 'zzz')).toEqual([])
  })
  it('caps at 20', () => {
    const many = buildEntries({ missions: Array.from({ length: 50 }, (_, i) => ({ name: `m${i}` })) })
    expect(rank(many, 'm')).toHaveLength(20)
  })
  it('shows only pages for an empty query, even when other kinds come first', () => {
    const mixed: PaletteEntry[] = [
      { kind: 'knight', label: 'galahad', sub: 'rt', to: '/fleet?knight=galahad' },
      { kind: 'page', label: 'Fleet', sub: '/fleet', to: '/fleet' },
    ]
    expect(rank(mixed, '').map(e => e.label)).toEqual(['Fleet'])
  })
  it('caps the pages shown for an empty query at 20', () => {
    const pages = buildEntries({ pages: Array.from({ length: 25 }, (_, i) => ({ path: `/p${i}`, label: `P${i}` })) })
    expect(rank(pages, '')).toHaveLength(20)
  })
  it('sub-text joins namespace and extra with a dot, and drops a missing part', () => {
    const [knight] = buildEntries({ knights: [{ name: 'galahad', namespace: 'rt', domain: 'security' }] }).filter(e => e.kind === 'knight')
    expect(knight.sub).toBe('rt · security')
    const [bare] = buildEntries({ knights: [{ name: 'bors', domain: 'galaxy' }] })
    expect(bare.sub).toBe('galaxy')
    const [none] = buildEntries({ knights: [{ name: 'kay' }] })
    expect(none.sub).toBe('')
  })
  it('links to a schedule or trigger with no namespace using an empty segment', () => {
    expect(buildEntries({ schedules: [{ name: 'nightly' }] })[0].to).toBe('/schedules//nightly')
    expect(buildEntries({ triggers: [{ name: 'hook' }] })[0].to).toBe('/triggers//hook')
  })
  it('ranks a word-start match above a substring match inside a word', () => {
    const es = buildEntries({ missions: [{ name: 'xahab' }, { name: 'ahab' }] })
    expect(rank(es, 'ahab').map(e => e.label)).toEqual(['ahab', 'xahab'])
  })
  it('ranks a match after a separator above one after a letter', () => {
    const es = buildEntries({ missions: [{ name: 'xgal' }, { name: 'a gal' }] })
    expect(rank(es, 'gal').map(e => e.label)).toEqual(['a gal', 'xgal'])
  })
  it('keeps the original order among equally ranked matches', () => {
    const names = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7']
    const es = buildEntries({ missions: names.map(name => ({ name })) })
    expect(rank(es, 'k').map(e => e.label)).toEqual(names)
  })
})
