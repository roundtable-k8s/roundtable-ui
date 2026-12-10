import { usePolledFetch } from './usePolledFetch'

export interface AppConfig {
  fleetPrefix?: string
  /** Namespace the dashboard runs in; new schedules default to it. */
  namespace?: string
  /** Trace viewer URL with a {traceId} placeholder; absent when not configured. */
  traceUrlTemplate?: string
}

const EMPTY: AppConfig = {}

/**
 * GET /api/config once (static for the life of the server, so not polled).
 * Every caller shares one request through the polled store; `{}` while loading or on failure.
 */
export function useConfig(): AppConfig {
  return usePolledFetch<AppConfig | null>('/api/config', 0, EMPTY).data ?? EMPTY
}
