import { usePolledFetch } from './usePolledFetch'
import { scheduleApi, type Schedule } from '../lib/schedules'

/**
 * One schedule (GET /api/schedules/:namespace/:name), shared by the detail page (polled) and the
 * edit form (loaded once). A missing namespace or name fetches nothing.
 * intervalMs <= 0 loads once.
 */
export function useSchedule(namespace: string | undefined, name: string | undefined, intervalMs: number) {
  const url = namespace && name ? scheduleApi(namespace, name) : null
  return usePolledFetch<Schedule | null>(url, intervalMs, null)
}
