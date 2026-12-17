import { usePolledFetch } from './usePolledFetch'
import type { RoundTable } from '../lib/types'

/** The RoundTables the API knows. */
export function useRoundTables(intervalMs = 30000): RoundTable[] {
  const { data } = usePolledFetch<RoundTable[]>('/api/roundtables', intervalMs, [])
  return Array.isArray(data) ? data : []
}

/** The RoundTable names, for the table selector. */
export function useTables(intervalMs = 30000): string[] {
  return useRoundTables(intervalMs).map((t) => t.name).sort()
}
