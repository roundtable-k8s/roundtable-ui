import { describe, it, expect } from 'vitest'
import { PAGES, SIDEBAR_GROUPS, findPage, isActivePath, pageActive, pageTitle, paletteEntries, groupPages, type PageDef } from './pages'

describe('pages', () => {
  it('has 12 pages, ten of them in the four sidebar groups', () => {
    expect(PAGES).toHaveLength(12)
    expect(SIDEBAR_GROUPS).toEqual(['Overview', 'Knights', 'Activity', 'Automation'])
    expect(SIDEBAR_GROUPS.map(g => groupPages(PAGES, g).map(p => p.label))).toEqual([
      ['Command Center', 'Chronicles'],
      ['Fleet', 'Talk'],
      ['Live', 'History', 'Failed & lost'],
      ['Chains', 'Schedules', 'Missions'],
    ])
  })
  it('Sessions and Architecture are off the sidebar but keep title and palette entry', () => {
    const inSidebar = SIDEBAR_GROUPS.flatMap(g => groupPages(PAGES, g)).map(p => p.path)
    for (const [path, label] of [['/sessions', 'Sessions'], ['/architecture', 'Architecture']]) {
      expect(inSidebar).not.toContain(path)
      expect(findPage(PAGES, path)?.label).toBe(label)
      expect(paletteEntries(PAGES)).toContainEqual({ path, label })
    }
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

describe('pages: matching and titles', () => {
  const page = (path: string) => PAGES.find(p => p.path === path)!

  it('lists every tab of every page in the palette with its exact path and title', () => {
    const entries = paletteEntries(PAGES)
    for (const { path, label } of [
      { path: '/fleet?tab=knights', label: 'Fleet: Knights' },
      { path: '/fleet?tab=queues', label: 'Fleet: Queues' },
      { path: '/live?tab=running', label: 'Live: Running' },
      { path: '/live?tab=flow', label: 'Live: Message Flow' },
      { path: '/history?tab=runs', label: 'History: Runs' },
      { path: '/history?tab=overnight', label: 'History: Overnight' },
      { path: '/schedules?tab=schedules', label: 'Schedules: Schedules' },
      { path: '/schedules?tab=triggers', label: 'Schedules: All triggers' },
      { path: '/missions?tab=missions', label: 'Missions: Missions' },
      { path: '/missions?tab=tables', label: 'Missions: Round Tables' },
    ]) {
      expect(entries).toContainEqual({ path, label })
    }
  })
  it('has no palette entry without a label or a tab id', () => {
    for (const e of paletteEntries(PAGES)) {
      expect(e.label).toMatch(/^\S/)
      expect(e.label).not.toContain('undefined')
      expect(e.path).not.toContain('undefined')
      expect(e.path).not.toMatch(/tab=$/)
    }
  })
  it('gives a page without tabs or views exactly one palette entry', () => {
    expect(paletteEntries([page('/sessions')])).toEqual([{ path: '/sessions', label: 'Sessions' }])
  })
  it('a tab title is not an error on a page without tabs', () => {
    expect(pageTitle(page('/chronicles'), 'anything')).toBe('Chronicles')
  })
  it('the root path matches only the exact root, not every path starting with //', () => {
    expect(isActivePath('/', '/')).toBe(true)
    expect(isActivePath('/chronicles', '/')).toBe(false)
    expect(isActivePath('//chronicles', '/')).toBe(false)
    expect(findPage(PAGES, '/')?.label).toBe('Command Center')
    expect(pageActive(page('/'), '/chronicles')).toBe(false)
  })
  it('a page is active on its own path and its owned prefixes only', () => {
    expect(pageActive(page('/schedules'), '/triggers/ns/name')).toBe(true)
    expect(pageActive(page('/fleet'), '/triggers')).toBe(false)
    expect(pageActive(page('/fleet'), '/fleetwood')).toBe(false)
  })
  it('the longest matching path wins even when a shorter one comes later', () => {
    const pages: PageDef[] = [
      { ...page('/missions'), path: '/missions/abc', label: 'Deep' },
      { ...page('/missions'), path: '/missions', label: 'Shallow' },
    ]
    expect(findPage(pages, '/missions/abc/1')?.label).toBe('Deep')
    expect(findPage(pages.slice().reverse(), '/missions/abc/1')?.label).toBe('Deep')
  })
  it('keeps the first page when two matching paths have the same length', () => {
    const pages: PageDef[] = [
      { ...page('/fleet'), path: '/a', label: 'First' },
      { ...page('/fleet'), path: '/b', owns: ['/a'], label: 'Second' },
    ]
    expect(findPage(pages, '/a/x')?.label).toBe('First')
  })
  it('the view title is chosen only when its query parameter is present', () => {
    const home = page('/')
    expect(pageTitle(home, null, undefined)).toBe('Command Center')
    expect(pageTitle(home, null, '')).toBe('Command Center')
    expect(pageTitle(home, null, '?costs=1')).toBe('Cost details')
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
