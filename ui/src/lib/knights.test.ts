import { describe, it, expect } from 'vitest'
import { KNIGHT_CONFIG, buildKnightConfigFromFleet, getKnightConfig, knightNameForDomain, domainIndex } from './knights'

describe('buildKnightConfigFromFleet', () => {
  it('keeps the built-in config and does not mutate it', () => {
    const cfg = buildKnightConfigFromFleet([{ name: 'galahad', domain: 'whatever' }])
    expect(cfg.galahad).toBe(KNIGHT_CONFIG.galahad)
    buildKnightConfigFromFleet([{ name: 'newbie', domain: 'qa' }])
    expect(KNIGHT_CONFIG.newbie).toBeUndefined()
  })
  it('derives emoji, colour and title from the domain of an unknown knight', () => {
    const cfg = buildKnightConfigFromFleet([{ name: 'tester', domain: 'qa' }])
    expect(cfg.tester).toEqual({ emoji: '🧪', color: 'text-lime-400', title: 'Qa', domain: 'qa' })
  })
  it('falls back to a robot and grey for an unknown domain', () => {
    const cfg = buildKnightConfigFromFleet([{ name: 'odd', domain: 'mystery' }])
    expect(cfg.odd).toEqual({ emoji: '🤖', color: 'text-gray-400', title: 'Mystery', domain: 'mystery' })
  })
})

describe('getKnightConfig', () => {
  it('returns the known config', () => {
    expect(getKnightConfig('kay').title).toBe('Research')
  })
  it('returns a default named after the knight when unknown', () => {
    expect(getKnightConfig('nobody')).toEqual({ emoji: '🤖', color: 'text-gray-400', title: 'nobody', domain: 'nobody' })
  })
})

describe('knightNameForDomain', () => {
  it('matches a knight name directly', () => {
    expect(knightNameForDomain('galahad')).toBe('galahad')
  })
  it('maps a domain to its first knight', () => {
    expect(knightNameForDomain('security')).toBe('galahad')
    expect(knightNameForDomain('coding')).toBe('coder-1')
  })
  it('returns null when nothing matches', () => {
    expect(knightNameForDomain('nope')).toBeNull()
  })
})

describe('domainIndex', () => {
  it('maps a domain to its only knight', () => {
    const idx = domainIndex([{ name: 'rt-ui', domain: 'ui' }, { name: 'kay', domain: 'research' }])
    expect(idx.get('ui')).toBe('rt-ui')
    expect(idx.get('research')).toBe('kay')
  })
  it('drops a domain shared by several knights and ignores empty domains', () => {
    const idx = domainIndex([{ name: 'a', domain: 'coding' }, { name: 'b', domain: 'coding' }, { name: 'c', domain: '' }])
    expect(idx.has('coding')).toBe(false)
    expect(idx.size).toBe(0)
  })
})

// Every built-in knight's display config, checked whole: emoji, colour, title and domain.
describe('KNIGHT_CONFIG', () => {
  it('gives each built-in knight its exact emoji, colour, title and domain', () => {
    expect(KNIGHT_CONFIG).toEqual({
      galahad: { emoji: '🛡️', color: 'text-red-400', title: 'Security', domain: 'security' },
      kay: { emoji: '📡', color: 'text-blue-400', title: 'Research', domain: 'research' },
      tristan: { emoji: '🏗️', color: 'text-cyan-400', title: 'Infrastructure', domain: 'infra' },
      gawain: { emoji: '☀️', color: 'text-yellow-400', title: 'Orchestrator', domain: 'project' },
      agravain: { emoji: '🗡️', color: 'text-orange-400', title: 'Pentest', domain: 'pentest' },
      bedivere: { emoji: '🏠', color: 'text-green-400', title: 'Home', domain: 'home' },
      percival: { emoji: '📋', color: 'text-purple-400', title: 'Finance', domain: 'finance' },
      patsy: { emoji: '🥥', color: 'text-amber-400', title: 'Vault', domain: 'vault' },
      gareth: { emoji: '🌿', color: 'text-emerald-400', title: 'Wellness', domain: 'wellness' },
      lancelot: { emoji: '⚔️', color: 'text-indigo-400', title: 'Career', domain: 'career' },
      'coder-1': { emoji: '💻', color: 'text-sky-400', title: 'Coder', domain: 'coding' },
      'coder-2': { emoji: '💻', color: 'text-sky-400', title: 'Coder', domain: 'coding' },
    })
  })
})

// Fleet knights of an unknown name get the emoji and colour of their domain.
describe('buildKnightConfigFromFleet domain defaults', () => {
  const DOMAIN_DEFAULTS: Array<[string, string, string]> = [
    ['security', '🛡️', 'text-red-400'],
    ['research', '📡', 'text-blue-400'],
    ['infra', '🏗️', 'text-cyan-400'],
    ['project', '☀️', 'text-yellow-400'],
    ['pentest', '🗡️', 'text-orange-400'],
    ['home', '🏠', 'text-green-400'],
    ['finance', '📋', 'text-purple-400'],
    ['vault', '🥥', 'text-amber-400'],
    ['wellness', '🌿', 'text-emerald-400'],
    ['career', '⚔️', 'text-indigo-400'],
    ['coding', '💻', 'text-sky-400'],
    ['lead', '👑', 'text-yellow-300'],
    ['backend', '⚙️', 'text-teal-400'],
    ['frontend', '🎨', 'text-pink-400'],
    ['data', '📊', 'text-violet-400'],
    ['qa', '🧪', 'text-lime-400'],
    ['devops', '🔧', 'text-orange-300'],
    ['planning', '🗺️', 'text-rose-400'],
    ['turtle', '🐢', 'text-emerald-300'],
  ]

  it.each(DOMAIN_DEFAULTS)('uses the emoji and colour for domain %s', (domain, emoji, color) => {
    const cfg = buildKnightConfigFromFleet([{ name: `k-${domain}`, domain }])[`k-${domain}`]
    expect(cfg).toEqual({
      emoji,
      color,
      title: domain.charAt(0).toUpperCase() + domain.slice(1),
      domain,
    })
  })

  it('keeps the robot and grey fallback for a domain with no emoji or colour', () => {
    const cfg = buildKnightConfigFromFleet([{ name: 'x', domain: 'nothing' }]).x
    expect(cfg.emoji).toBe('🤖')
    expect(cfg.color).toBe('text-gray-400')
  })
})
