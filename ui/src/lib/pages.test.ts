import { describe, it, expect } from 'vitest'
import { PAGES, SIDEBAR_GROUPS, findPage, pageTitle, paletteEntries, groupPages, type PageDef } from './pages'

describe('pages', () => {
  it('groups all 13 pages into the four sidebar groups', () => {
    expect(PAGES).toHaveLength(13)
    expect(SIDEBAR_GROUPS).toEqual(['Overview', 'Knights', 'Activity', 'Automation'])
    expect(SIDEBAR_GROUPS.flatMap(g => groupPages(PAGES, g))).toHaveLength(13)
  })
  it('a page without a group is off the sidebar but keeps title and palette entry', () => {
    const pages: PageDef[] = PAGES.map(p => p.path === '/sessions' ? { ...p, group: undefined } : p)
    expect(SIDEBAR_GROUPS.flatMap(g => groupPages(pages, g)).map(p => p.path)).not.toContain('/sessions')
    expect(findPage(pages, '/sessions')?.label).toBe('Sessions')
    expect(paletteEntries(pages)).toContainEqual({ path: '/sessions', label: 'Sessions' })
  })
  it('finds nested routes by prefix, longest first', () => {
    expect(findPage(PAGES, '/missions/abc')?.label).toBe('Missions')
    expect(findPage(PAGES, '/nope')).toBeUndefined()
  })
  it('trigger routes belong to Schedules and its triggers tab keeps a title and palette entry', () => {
    expect(findPage(PAGES, '/triggers/ns/name')?.path).toBe('/schedules')
    expect(pageTitle(findPage(PAGES, '/triggers')!, 'triggers')).toBe('Schedules: All triggers')
    expect(paletteEntries(PAGES)).toContainEqual({ path: '/schedules?tab=triggers', label: 'Schedules: All triggers' })
    expect(PAGES.some(p => p.path === '/triggers')).toBe(false)
  })
  it('Round Tables is a tab of Missions: no sidebar entry, but a title and palette entry', () => {
    expect(PAGES.find(p => p.path === '/roundtables')).toBeUndefined()
    expect(pageTitle(PAGES.find(p => p.path === '/missions')!, 'tables')).toBe('Missions: Round Tables')
    expect(paletteEntries(PAGES)).toContainEqual({ path: '/missions?tab=tables', label: 'Missions: Round Tables' })
  })
  it('names a tab in the title and the palette', () => {
    const history: PageDef = { ...PAGES.find(p => p.path === '/history')!, tabs: [{ id: 'overnight', label: 'Overnight' }] }
    expect(pageTitle(history, 'overnight')).toBe('History: Overnight')
    expect(pageTitle(history, 'unknown')).toBe('History')
    expect(paletteEntries([history])).toEqual([
      { path: '/history', label: 'History' },
      { path: '/history?tab=overnight', label: 'History: Overnight' },
    ])
  })

  it('names the cost view and gives it a palette entry', () => {
    const home = PAGES.find(p => p.path === '/')!
    expect(pageTitle(home, null, '?costs=1&table=x')).toBe('Cost details')
    expect(pageTitle(home, null, '?costs=0')).toBe('Command Center')
    expect(paletteEntries(PAGES)).toContainEqual({ path: '/?costs=1', label: 'Cost details' })
    expect(PAGES.map(p => p.path)).not.toContain('/costs')
  })
})

describe('Talk page', () => {
  it('has Chat and Dispatch palette entries and tab titles', () => {
    const talk = PAGES.find(p => p.path === '/talk')!
    expect(talk.group).toBe('Knights')
    expect(paletteEntries(PAGES)).toEqual(expect.arrayContaining([
      { path: '/talk?tab=chat', label: 'Talk: Chat' },
      { path: '/talk?tab=dispatch', label: 'Talk: Dispatch' },
    ]))
  })
})
