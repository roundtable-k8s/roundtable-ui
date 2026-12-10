import { useMemo } from 'react'
import { usePolledFetch } from './usePolledFetch'
import { usageUrl, type UsageOpts, type UsageResponse, type UsageWindow } from '../lib/usage'

/** GET /api/usage over a window. `unavailable` is true when the API answers "usage not available" (503): hide the charts. */
export function useUsage(w: UsageWindow | null, opts: UsageOpts = {}, enabled = true) {
  const url = useMemo(
    () => (w && enabled ? usageUrl(w, opts) : null),
    [w, enabled, opts.table, opts.knight, opts.groupBy?.join(',')], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const { data, loading, error, errorStatus } = usePolledFetch<UsageResponse | null>(url, 0, null)
  return { data, loading, error, unavailable: errorStatus === 503 }
}
