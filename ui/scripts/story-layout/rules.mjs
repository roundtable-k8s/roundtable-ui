// Pure rule helpers for scripts/story-layout-check.mjs. Kept free of
// Playwright so they can be unit tested (rules.test.mjs).

/** Rule names, in the order they are checked. */
export const RULE_NAMES = ['renders', 'console-error', 'no-overlap', 'no-horizontal-overflow', 'no-clipped-text', 'contrast']

/** Pixels two text boxes may share on each axis before they count as overlapping. */
export const OVERLAP_TOLERANCE = 3

/** Width and height of the intersection of two rects ({x, y, width, height}). */
export function intersection(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return { width: Math.max(0, w), height: Math.max(0, h) }
}

/**
 * Pairs of text boxes that overlap by more than `tolerance` pixels on both axes.
 * Each item: { id, text, rect, ancestors: id[], layer }. Items where one is an
 * ancestor of the other are skipped (nested text), as are items in different
 * layers (an open overlay such as a modal covers the page on purpose).
 */
export function findOverlaps(items, tolerance = OVERLAP_TOLERANCE) {
  const out = []
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]
      const b = items[j]
      if (a.layer !== b.layer) continue
      if (a.id === b.id || a.ancestors.includes(b.id) || b.ancestors.includes(a.id)) continue
      const { width, height } = intersection(a.rect, b.rect)
      if (width > tolerance && height > tolerance) out.push([a, b])
    }
  }
  return out
}

/** True when the document is wider than the viewport (1px rounding allowed). */
export function overflowsHorizontally(documentWidth, viewportWidth) {
  return documentWidth > viewportWidth + 1
}

/**
 * True when an element's text is cut off without a sign of deliberate
 * truncation: content wider than the box, overflow hiding it, and neither a
 * `title` nor `text-overflow: ellipsis`.
 */
export function isClippedText({ scrollWidth, clientWidth, overflowX, textOverflow, title }) {
  if (scrollWidth <= clientWidth + 1) return false
  if (overflowX !== 'hidden' && overflowX !== 'clip') return false
  if (title) return false
  if (textOverflow === 'ellipsis') return false
  return true
}

/** axe-core colour-contrast violations that fail the check. */
export function seriousContrast(violations) {
  return violations.filter((v) => v.id === 'color-contrast' && (v.impact === 'serious' || v.impact === 'critical'))
}

/**
 * Reads a story's `parameters.rules`: `{ skip: [rule, ...], reason: '...' }`, the
 * same shape the jsdom story rules (src/test/storyRules.ts) use. Names that are
 * not layout rules belong to the jsdom rules and are ignored here. Returns
 * { skips: Map<rule, reason>, errors: string[] }.
 */
export function parseSkips(parameters) {
  const skips = new Map()
  const errors = []
  const rules = parameters?.rules
  if (rules == null) return { skips, errors }
  const skip = rules.skip ?? []
  if (!Array.isArray(skip)) {
    errors.push('parameters.rules.skip must be an array of rule names')
    return { skips, errors }
  }
  const mine = skip.filter((r) => RULE_NAMES.includes(r))
  if (mine.length && !(typeof rules.reason === 'string' && rules.reason.trim())) {
    errors.push(`skip of ${mine.join(', ')} needs a non-empty parameters.rules.reason`)
    return { skips, errors }
  }
  for (const r of mine) skips.set(r, rules.reason.trim())
  return { skips, errors }
}

/** Shortens element text for a failure line. */
export function label(text, max = 60) {
  const t = String(text).replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}
