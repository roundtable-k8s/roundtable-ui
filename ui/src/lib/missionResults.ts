/** One step of a chain in the stored mission results document. */
export interface ResultStep {
  name: string
  output?: string
  error?: string
}

/** One chain of a mission in the stored results document. */
export interface ResultChain {
  name: string
  output?: string
  steps: ResultStep[]
}

function text(v: unknown): string | undefined {
  if (v == null) return undefined
  if (typeof v === 'string') return v.trim() === '' ? undefined : v
  return JSON.stringify(v, null, 2)
}

/**
 * The chains of a results document (`chains.<name>.output`, `chains.<name>.steps[]`).
 * The document's own `phase` is ignored: it is stored during cleanup, so the
 * page uses the mission's phase instead.
 */
export function resultChains(doc: unknown): ResultChain[] {
  if (!doc || typeof doc !== 'object') return []
  const chains = (doc as { chains?: unknown }).chains
  if (!chains || typeof chains !== 'object' || Array.isArray(chains)) return []
  return Object.entries(chains as Record<string, unknown>).map(([name, raw]) => {
    const c = (raw && typeof raw === 'object' ? raw : {}) as { output?: unknown; steps?: unknown }
    const steps = Array.isArray(c.steps) ? c.steps : []
    return {
      name,
      output: text(c.output),
      steps: steps.map((s, i) => {
        const st = (s && typeof s === 'object' ? s : {}) as { name?: unknown; output?: unknown; error?: unknown }
        return { name: typeof st.name === 'string' && st.name ? st.name : `step ${i + 1}`, output: text(st.output), error: text(st.error) }
      }),
    }
  })
}
