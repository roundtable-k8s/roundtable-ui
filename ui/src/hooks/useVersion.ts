import { usePolledFetch } from './usePolledFetch'

export interface VersionInfo {
  version?: string
  commit?: string
  buildTime?: string
  goVersion?: string
}

/** GET /api/version once (no polling); null while loading or on failure. */
export function useVersion(): VersionInfo | null {
  return usePolledFetch<VersionInfo | null>('/api/version', 0, null).data ?? null
}
