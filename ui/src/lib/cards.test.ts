import { describe, it, expect } from 'vitest'
import {
  applyCardPush,
  cardForKnight,
  cardKey,
  cardLoad,
  cardSkillTags,
  isSkillFilterActive,
  matchesSkillFilter,
  parseCard,
  parseCardEntry,
  parseCardPush,
  parseCardsResponse,
} from './cards'
import { galahadCard, patsyCard } from '../test/fixtures/cards'

const raw = {
  schemaVersion: 1,
  name: 'galahad',
  description: 'Security analyst',
  version: 7,
  skills: [{ id: 'cve-triage', description: 'Triage', tags: ['security', 3] }, { nope: true }],
  roundtable: { table: 'personal', knight: 'galahad', model: 'm', tools: ['nmap'], suspended: false },
}

describe('parseCardsResponse', () => {
  it('parses entries and skips unusable ones', () => {
    const m = parseCardsResponse({
      cards: [
        { table: 'personal', knight: 'galahad', card: raw, live: true, stats: { activeTasks: 0 } },
        { table: 'personal', knight: 'kay', card: JSON.stringify({ ...raw, name: 'kay' }), live: false, stats: null },
        { table: 'personal', knight: 'bad', card: 'not json' },
        'garbage',
      ],
    })
    expect([...m.keys()]).toEqual(['personal.galahad', 'personal.kay'])
    const g = m.get('personal.galahad')!
    expect(g.live).toBe(true)
    expect(g.card.version).toBe('7')
    expect(g.card.skills).toEqual([{ id: 'cve-triage', name: 'cve-triage', description: 'Triage', tags: ['security'] }])
    expect(g.card.roundtable.tools).toEqual(['nmap'])
    expect(m.get('personal.kay')!.live).toBe(false)
  })

  it('tolerates missing or odd bodies', () => {
    expect(parseCardsResponse(null).size).toBe(0)
    expect(parseCardsResponse({}).size).toBe(0)
    expect(parseCardsResponse({ cards: 'x' }).size).toBe(0)
  })
})

describe('card pushes', () => {
  it('upserts and deletes', () => {
    let m = parseCardsResponse({ cards: [] })
    const up = parseCardPush({ table: 'personal', knight: 'galahad', card: raw, live: true, stats: null })!
    m = applyCardPush(m, up)
    expect(m.get(cardKey('personal', 'galahad'))!.card.description).toBe('Security analyst')
    const del = parseCardPush({ table: 'personal', knight: 'galahad', deleted: true })!
    expect(del).toEqual({ op: 'delete', table: 'personal', knight: 'galahad' })
    m = applyCardPush(m, del)
    expect(m.size).toBe(0)
  })

  it('ignores malformed pushes', () => {
    expect(parseCardPush(null)).toBeNull()
    expect(parseCardPush({ deleted: true })).toBeNull()
    expect(parseCardPush({ table: 't', knight: 'k' })).toBeNull()
  })
})

describe('cardForKnight', () => {
  const m = new Map([
    ['a.galahad', { ...galahadCard, table: 'a' }],
    ['b.galahad', { ...galahadCard, table: 'b' }],
  ])
  it('matches case-insensitively and prefers the given table', () => {
    expect(cardForKnight(m, 'Galahad')!.table).toBe('a')
    expect(cardForKnight(m, 'galahad', 'b')!.table).toBe('b')
    expect(cardForKnight(m, 'galahad', 'zzz')!.table).toBe('a')
    expect(cardForKnight(m, 'kay')).toBeUndefined()
  })
  it('picks the card of the knight\'s own table, not the first in the map', () => {
    expect(cardForKnight(m, 'galahad', 'a')!.table).toBe('a')
    expect(cardForKnight(m, 'galahad', 'b')!.table).toBe('b')
  })
})

describe('cardLoad', () => {
  it('reads counters from micro STATS endpoint data', () => {
    expect(cardLoad(galahadCard)).toEqual({ active: 1, max: 3 })
  })
  it('reads flat stats and falls back for max', () => {
    expect(cardLoad({ ...galahadCard, stats: { activeTasks: 2 } }, 5)).toEqual({ active: 2, max: 5 })
  })
  it('sums per-pod stats arrays', () => {
    const stats = [{ activeTasks: 1, maxConcurrentTasks: 2 }, { endpoints: [{ data: { activeTasks: 2, maxConcurrentTasks: 2 } }] }]
    expect(cardLoad({ ...galahadCard, stats })).toEqual({ active: 3, max: 4 })
  })
  it('is null without stats or card', () => {
    expect(cardLoad(patsyCard)).toBeNull()
    expect(cardLoad(undefined)).toBeNull()
  })
})

describe('skill filter', () => {
  it('collects sorted unique tags', () => {
    expect(cardSkillTags([galahadCard, patsyCard])).toEqual(['design', 'security', 'vault'])
  })

  it('matches everything when inactive', () => {
    expect(matchesSkillFilter(undefined, {})).toBe(true)
    expect(matchesSkillFilter(undefined, { text: '  ' })).toBe(true)
  })

  it('matches by tag, case-insensitively', () => {
    expect(matchesSkillFilter(galahadCard, { tag: 'Security' })).toBe(true)
    expect(matchesSkillFilter(patsyCard, { tag: 'security' })).toBe(false)
  })

  it('matches free text on name, description and tags', () => {
    expect(matchesSkillFilter(galahadCard, { text: 'cve' })).toBe(true)
    expect(matchesSkillFilter(galahadCard, { text: 'design doc' })).toBe(true)
    expect(matchesSkillFilter(galahadCard, { text: 'design' })).toBe(true)
    expect(matchesSkillFilter(galahadCard, { text: 'kubernetes' })).toBe(false)
  })

  it('requires tag and text on the same skill', () => {
    expect(matchesSkillFilter(galahadCard, { tag: 'design', text: 'threat' })).toBe(true)
    expect(matchesSkillFilter(galahadCard, { tag: 'design', text: 'cve' })).toBe(false)
  })

  it('never matches a knight without a card when active', () => {
    expect(matchesSkillFilter(undefined, { text: 'cve' })).toBe(false)
  })

  it('treats a blank tag as no filter', () => {
    expect(isSkillFilterActive({ tag: '  ' })).toBe(false)
    expect(matchesSkillFilter(undefined, { tag: '  ' })).toBe(true)
    expect(matchesSkillFilter(patsyCard, { tag: '  ' })).toBe(true)
  })

  it('matches text only against the fields a skill has', () => {
    const bare = { ...galahadCard, card: { ...galahadCard.card, skills: [{ name: 'vault' }] } }
    expect(matchesSkillFilter(bare, { text: 'vault' })).toBe(true)
    expect(matchesSkillFilter(bare, { text: 'zzz' })).toBe(false)
    expect(matchesSkillFilter(bare, { text: 'stryker' })).toBe(false)
  })
})

describe('lenient field parsing', () => {
  it('treats empty strings and non-finite numbers as absent', () => {
    const c = parseCard({
      name: '',
      description: '',
      version: '',
      roundtable: { table: '', knight: '', tools: ['', 'nmap'], tags: [''], readyReplicas: Number.NaN },
    })!
    expect(c.name).toBeUndefined()
    expect(c.description).toBeUndefined()
    expect(c.version).toBeUndefined()
    expect(c.roundtable.table).toBeUndefined()
    expect(c.roundtable.knight).toBeUndefined()
    expect(c.roundtable.tools).toEqual(['nmap'])
    expect(c.roundtable.tags).toEqual([])
    expect(c.roundtable.readyReplicas).toBeUndefined()
  })

  it('keeps readyReplicas only when it is a finite number', () => {
    expect(parseCard({ roundtable: { readyReplicas: 2 } })!.roundtable.readyReplicas).toBe(2)
    expect(parseCard({ roundtable: { readyReplicas: '2' } })!.roundtable.readyReplicas).toBeUndefined()
    expect(parseCard({ roundtable: { readyReplicas: Number.POSITIVE_INFINITY } })!.roundtable.readyReplicas).toBeUndefined()
  })

  it('leaves version undefined when the card has none', () => {
    expect(parseCard({ name: 'x' })!.version).toBeUndefined()
    expect(parseCard({ name: 'x', version: 1.5 })!.version).toBe('1.5')
  })

  it('reads suspended only when it is exactly true', () => {
    expect(parseCard({ roundtable: { suspended: true } })!.roundtable.suspended).toBe(true)
    expect(parseCard({ roundtable: { suspended: false } })!.roundtable.suspended).toBe(false)
    expect(parseCard({ roundtable: { suspended: 'true' } })!.roundtable.suspended).toBe(false)
    expect(parseCard({})!.roundtable.suspended).toBe(false)
  })

  it('defaults skills to an empty list and drops unusable skills', () => {
    expect(parseCard({ name: 'x' })!.skills).toEqual([])
    expect(parseCard({ skills: 'x' })!.skills).toEqual([])
    expect(parseCard({ skills: [null, 'cve', 5, { name: 'ok' }] })!.skills).toEqual([{ name: 'ok' }])
  })

  it('rejects a null or unnamed entry', () => {
    expect(parseCardEntry(null)).toBeNull()
    expect(parseCardEntry({ table: 't', card: { skills: [] } })).toBeNull()
    expect(parseCardsResponse({ cards: [null] }).size).toBe(0)
  })

  it('takes table and knight from the entry, then the card, then the card name', () => {
    expect(parseCardEntry({ card: { roundtable: { table: 'rt-table', knight: 'rt-knight' }, skills: [] } })).toMatchObject({
      table: 'rt-table',
      knight: 'rt-knight',
    })
    expect(parseCardEntry({ card: { name: 'kay', skills: [] } })).toMatchObject({ table: '', knight: 'kay' })
    expect(parseCardEntry({ knight: 'raw', card: { roundtable: { knight: 'rt' }, skills: [] } })!.knight).toBe('raw')
  })

  it('defaults stats to null and live to true only when true', () => {
    const e = parseCardEntry({ knight: 'k', card: { name: 'k', skills: [] } })!
    expect(e.stats).toBeNull()
    expect(e.live).toBe(false)
    expect(parseCardEntry({ knight: 'k', live: 'yes', card: { name: 'k', skills: [] } })!.live).toBe(false)
  })

  it('deletes with an empty table when the push has none', () => {
    expect(parseCardPush({ deleted: true, knight: 'k' })).toEqual({ op: 'delete', table: '', knight: 'k' })
    expect(parseCardPush({ deleted: true, table: 5, knight: 'k' })).toEqual({ op: 'delete', table: '', knight: 'k' })
  })

  it('ignores skills without tags when collecting tags', () => {
    const bare = { ...galahadCard, card: { ...galahadCard.card, skills: [{ name: 'x' }] } }
    expect(cardSkillTags([bare])).toEqual([])
  })
})

describe('cardLoad edge cases', () => {
  it('reads counters from flat stats data', () => {
    expect(cardLoad({ ...galahadCard, stats: { data: { activeTasks: 2, maxConcurrentTasks: 4 } } })).toEqual({ active: 2, max: 4 })
  })

  it('ignores endpoints without data', () => {
    const stats = { endpoints: ['x', null, { name: 'card' }, { data: { activeTasks: 1, maxConcurrentTasks: 2 } }] }
    expect(cardLoad({ ...galahadCard, stats })).toEqual({ active: 1, max: 2 })
  })

  it('skips per-pod stats without counters', () => {
    expect(cardLoad({ ...galahadCard, stats: [{ activeTasks: 1 }, { endpoints: [] }] })).toEqual({ active: 1 })
  })

  it('sums max only where it is reported', () => {
    expect(cardLoad({ ...galahadCard, stats: [{ activeTasks: 1 }, { activeTasks: 1, maxConcurrentTasks: 2 }] })).toEqual({ active: 2, max: 2 })
    expect(cardLoad({ ...galahadCard, stats: [{ activeTasks: 1, maxConcurrentTasks: 2 }, { activeTasks: 1 }] })).toEqual({ active: 2, max: 2 })
    expect(cardLoad({ ...galahadCard, stats: [{ activeTasks: 1, maxConcurrentTasks: 2 }, { activeTasks: 1, maxConcurrentTasks: 3 }] })).toEqual({
      active: 2,
      max: 5,
    })
    expect(cardLoad({ ...galahadCard, stats: [{ activeTasks: 1 }, { activeTasks: 1 }] }, 4)).toEqual({ active: 2, max: 4 })
  })
})
