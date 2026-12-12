/**
 * Moved routes: old path -> new path. Query string and hash are kept whole, so
 * `?table=` and every other parameter survive. /costs moved into Command Center's cost panel; Chat and Dispatch moved into the Talk page; /roundtables became a tab of Missions; Queues moved into a Fleet tab.
 */
export const REDIRECTS: Record<string, string> = {
  '/costs': '/?costs=1',
  '/triggers': '/schedules?tab=triggers',
  '/runs': '/history?tab=runs',
  '/overnight': '/history?tab=overnight',
  '/chat': '/talk?tab=chat',
  '/quests': '/talk?tab=dispatch',
  '/roundtables': '/missions?tab=tables',
  '/queues': '/fleet?tab=queues',
  '/running': '/live',
  '/flow': '/live?tab=flow',
}

/** Target URL for a moved route, or null when `pathname` has not moved. `to` may carry its own query (e.g. `?tab=`); the old query is appended to it. */
export function redirectTarget(pathname: string, search: string, hash = '', redirects: Record<string, string> = REDIRECTS): string | null {
  const to = Object.prototype.hasOwnProperty.call(redirects, pathname) ? redirects[pathname] : undefined
  if (to === undefined) return null
  const extra = search.replace(/^\?/, '')
  const joined = extra ? `${to}${to.includes('?') ? '&' : '?'}${extra}` : to
  return joined + hash
}
