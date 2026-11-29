// Baseline comparison for scripts/story-layout-check.mjs. The baseline lists
// known failures as { story, width, rule }; the check fails only on a failure
// that is not listed, and the list can only shrink (see CONTRIBUTING.md).

/** Stable identity of a failure or baseline entry. */
export const keyOf = (e) => `${e.story} @${e.width} [${e.rule}]`

const byKey = (a, b) => keyOf(a).localeCompare(keyOf(b), 'en') || 0

/** Unique { story, width, rule } entries of a list of failures, sorted. */
export function toEntries(failures) {
  const seen = new Map()
  for (const f of failures) seen.set(keyOf(f), { story: f.story, width: f.width, rule: f.rule })
  return [...seen.values()].sort(byKey)
}

/** Parses the baseline file's text; throws on anything malformed. */
export function parseBaseline(text) {
  const data = JSON.parse(text)
  if (!data || !Array.isArray(data.entries)) throw new Error('baseline must be { "entries": [...] }')
  for (const e of data.entries) {
    if (typeof e?.story !== 'string' || typeof e?.rule !== 'string' || !Number.isInteger(e?.width)) {
      throw new Error(`bad baseline entry: ${JSON.stringify(e)}`)
    }
  }
  return data.entries.map(({ story, width, rule }) => ({ story, width, rule }))
}

/** Baseline file text for a list of entries. */
export function formatBaseline(entries) {
  return JSON.stringify({ entries: [...entries].sort(byKey) }, null, 1) + '\n'
}

/**
 * Splits the current failures against the baseline.
 * - fresh: failures whose { story, width, rule } is not in the baseline (these fail the run)
 * - known: failures covered by the baseline
 * - fixed: baseline entries that no longer fail (only when `complete`: every
 *   story was checked, so a missing failure means it is fixed, not unchecked)
 * - remaining: number of baseline entries that still fail
 */
export function compareBaseline(failures, baseline, { complete = true } = {}) {
  const base = new Set(baseline.map(keyOf))
  const failing = new Set(failures.map(keyOf))
  const fresh = failures.filter((f) => !base.has(keyOf(f)))
  const known = failures.filter((f) => base.has(keyOf(f)))
  const fixed = complete ? baseline.filter((e) => !failing.has(keyOf(e))) : []
  const remaining = baseline.filter((e) => failing.has(keyOf(e))).length
  return { fresh, known, fixed, remaining }
}

/** The baseline after --update-baseline: entries that still fail, plus new ones only with addNew. */
export function updateBaseline(failures, baseline, { addNew = false, complete = true } = {}) {
  const { fresh, fixed } = compareBaseline(failures, baseline, { complete })
  const drop = new Set(fixed.map(keyOf))
  const kept = baseline.filter((e) => !drop.has(keyOf(e)))
  return addNew ? toEntries([...kept, ...fresh]) : kept
}
