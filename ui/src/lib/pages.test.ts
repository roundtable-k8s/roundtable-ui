import { describe, it, expect } from 'vitest'
import { PAGES, SIDEBAR_GROUPS, findPage, pageTitle, paletteEntries, groupPages, type PageDef } from './pages'

describe('pages', () => {
  it('groups all 20 pages into the four sidebar groups', () => {
    expect(PAGES).toHaveLength(20)
    expect(SIDEBAR_GROUPS).toEqual(['Overview', 'Knights', 'Activity', 'Automation'])
    expect(SIDEBAR_GROUPS.flatMap(g => groupPages(PAGES, g))).toHaveLength(20)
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
  it('names a tab in the title and the palette', () => {
    const history: PageDef = { ...PAGES.find(p => p.path === '/history')!, tabs: [{ id: 'overnight', label: 'Overnight' }] }
    expect(pageTitle(history, 'overnight')).toBe('History: Overnight')
    expect(pageTitle(history, 'unknown')).toBe('History')
    expect(paletteEntries([history])).toEqual([
      { path: '/history', label: 'History' },
      { path: '/history?tab=overnight', label: 'History: Overnight' },
    ])
  })
})
