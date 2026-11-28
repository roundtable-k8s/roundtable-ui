import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchFresh } from '../lib/polledStore'
import { mapLimit, INTROSPECT_CONCURRENCY } from '../lib/mapLimit'
import { SESSION_TIMEOUT_MS, type KnightSessionStats } from './useKnightSession'

/** The session-stats introspection URL of one knight. */
export const sessionStatsUrl = (name: string) => `/api/fleet/${encodeURIComponent(name)}/session?type=stats`

/**
 * Session stats of each named knight, through the polled store (one request in flight per
 * knight, shared with every other caller), INTROSPECT_CONCURRENCY at a time. Knights whose
 * stats could not be read are omitted.
 */
export async function fetchSessionStats(names: string[]): Promise<Record<string, KnightSessionStats>> {
  const results = await mapLimit(names, INTROSPECT_CONCURRENCY, name =>
    fetchFresh<KnightSessionStats>(sessionStatsUrl(name), 0, { timeoutMs: SESSION_TIMEOUT_MS }))
  const out: Record<string, KnightSessionStats> = {}
  results.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value) out[names[i]] = { ...r.value, supported: true }
  })
  return out
}

/**
 * Session stats of many knights, loaded on demand (`load`), for the dashboard's cost and the
 * fleet performance comparison. `load(names)` merges the answers into `stats`;
 * `load(names, { replace: true })` makes them the whole set. A load that ends after unmount,
 * or after a newer replacing load, does not touch the state.
 */
export function useSessionStats() {
  const [stats, setStats] = useState<Record<string, KnightSessionStats>>({})
  const alive = useRef(true)
  const generation = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const load = useCallback(async (names: string[], opts: { replace?: boolean } = {}) => {
    const gen = opts.replace ? ++generation.current : generation.current
    const got = await fetchSessionStats(names)
    if (!alive.current || gen !== generation.current) return got
    if (opts.replace) setStats(got)
    else if (Object.keys(got).length > 0) setStats(prev => ({ ...prev, ...got }))
    return got
  }, [])
  return { stats, load }
}
