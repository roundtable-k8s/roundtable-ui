import { useMemo } from 'react'
import { usePolledFetch } from './usePolledFetch'
import { historyUrl, type HistoryOpts, type HistoryIndex, type HistoryResponse, type HistoryWindow } from '../lib/history'

/** GET /api/history. `index` is null while loading, and when history is not configured (or the call failed). */
export function useHistoryIndex(enabled = true) {
  const { data, loading, errorStatus } = usePolledFetch<HistoryIndex | null>(enabled ? '/api/history' : null, 0, null)
  const index = data?.configured ? data : null
  return { index, loading, notConfigured: errorStatus === 503 || (data != null && !data.configured) }
}

/** One history query over a window. A null query or window does not fetch. */
export function useHistorySeries(query: string | null, window: HistoryWindow | null, opts: HistoryOpts = {}) {
  const url = useMemo(
    () => (query && window ? historyUrl(query, window, opts) : null),
    [query, window, opts.table, opts.knight, opts.trigger, opts.chain], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const { data, loading, error } = usePolledFetch<HistoryResponse | null>(url, 0, null)
  return { data, loading, error }
}
