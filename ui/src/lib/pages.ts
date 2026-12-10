import type { ComponentType } from 'react'
import { Shield, GitGraph, BookOpen, Link2, TreePine, LayoutDashboard, Target, Network, Activity, Skull, MessageSquare, CalendarClock, History } from 'lucide-react'

export type SidebarGroup = 'Overview' | 'Knights' | 'Activity' | 'Automation'

/** Sidebar groups in display order. */
export const SIDEBAR_GROUPS: SidebarGroup[] = ['Overview', 'Knights', 'Activity', 'Automation']

/** A section of a page that a URL parameter opens. */
export interface PageView { param: string; value: string; label: string }

export interface PageTab { id: string; label: string }

/** Tabs of the Missions page; the Round Tables tab replaced the old /roundtables page. */
export const MISSIONS_TABS: PageTab[] = [{ id: 'missions', label: 'Missions' }, { id: 'tables', label: 'Round Tables' }]

export interface PageDef {
  path: string
  label: string
  icon: ComponentType<{ className?: string }>
  /** Sidebar group. A page without one is not in the sidebar but keeps its title and palette entry. */
  group?: SidebarGroup
  /** Tabs of the page, selected with `?tab=`; each can name itself in titles and the palette. */
  tabs?: PageTab[]
  /** Extra path prefixes that belong to this page: they highlight it in the sidebar and take its title. */
  owns?: string[]
  /** Views opened by a query parameter (`?costs=1`); each has its own tab title and palette entry. */
  views?: PageView[]
}

/** Every page of the app. The sidebar, the tab title and the command palette all read this list. */
export const PAGES: PageDef[] = [
  { path: '/', icon: LayoutDashboard, label: 'Command Center', group: 'Overview', views: [{ param: 'costs', value: '1', label: 'Cost details' }] },
  { path: '/chronicles', icon: BookOpen, label: 'Chronicles', group: 'Overview' },
  { path: '/architecture', icon: Network, label: 'Architecture', group: 'Overview' },
  { path: '/fleet', icon: Shield, label: 'Fleet', group: 'Knights', tabs: [{ id: 'knights', label: 'Knights' }, { id: 'queues', label: 'Queues' }] },
  { path: '/talk', icon: MessageSquare, label: 'Talk', group: 'Knights', tabs: [{ id: 'chat', label: 'Chat' }, { id: 'dispatch', label: 'Dispatch' }] },
  { path: '/sessions', icon: TreePine, label: 'Sessions', group: 'Knights' },
  { path: '/running', icon: Activity, label: 'Running', group: 'Activity' },
  { path: '/flow', icon: GitGraph, label: 'Message Flow', group: 'Activity' },
  { path: '/history', icon: History, label: 'History', group: 'Activity', tabs: [{ id: 'runs', label: 'Runs' }, { id: 'overnight', label: 'Overnight' }] },
  { path: '/failed', icon: Skull, label: 'Failed & lost', group: 'Activity' },
  { path: '/chains', icon: Link2, label: 'Chains', group: 'Automation' },
  { path: '/schedules', icon: CalendarClock, label: 'Schedules', group: 'Automation', owns: ['/triggers'], tabs: [{ id: 'schedules', label: 'Schedules' }, { id: 'triggers', label: 'All triggers' }] },
  { path: '/missions', icon: Target, label: 'Missions', group: 'Automation', tabs: MISSIONS_TABS },
]

export function isActivePath(pathname: string, path: string): boolean {
  return path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(path + '/')
}

/** True when `pathname` is the page's own path or one of its `owns` prefixes. */
export function pageActive(page: PageDef, pathname: string): boolean {
  return isActivePath(pathname, page.path) || (page.owns ?? []).some(p => isActivePath(pathname, p))
}

/** The page a pathname belongs to; the longest matching path wins. */
export function findPage(pages: PageDef[], pathname: string): PageDef | undefined {
  let best: PageDef | undefined
  let bestLen = -1
  for (const p of pages) {
    for (const path of [p.path, ...(p.owns ?? [])]) {
      if (isActivePath(pathname, path) && path.length > bestLen) { best = p; bestLen = path.length }
    }
  }
  return best
}

/** The page's name (or the label of the view `search` opens), extended with the tab's label ("History: Overnight") when `tab` names one of its tabs. */
export function pageTitle(page: PageDef, tab?: string | null, search?: string): string {
  const q = search === undefined ? null : new URLSearchParams(search)
  const view = q ? page.views?.find(v => q.get(v.param) === v.value) : undefined
  if (view) return view.label
  const t = tab ? page.tabs?.find(x => x.id === tab) : undefined
  return t ? `${page.label}: ${t.label}` : page.label
}

/** Palette entries: one per page, plus one per tab (`/path?tab=id`). */
export function paletteEntries(pages: PageDef[]): { path: string; label: string }[] {
  const out: { path: string; label: string }[] = []
  for (const p of pages) {
    out.push({ path: p.path, label: p.label })
    for (const v of p.views ?? []) out.push({ path: `${p.path}?${v.param}=${encodeURIComponent(v.value)}`, label: v.label })
    for (const t of p.tabs ?? []) out.push({ path: `${p.path}?tab=${encodeURIComponent(t.id)}`, label: pageTitle(p, t.id) })
  }
  return out
}

/** Pages shown in the sidebar under `group`. */
export function groupPages(pages: PageDef[], group: SidebarGroup): PageDef[] {
  return pages.filter(p => p.group === group)
}

