import { describe, it, expect } from 'vitest'
import { readdirSync, existsSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

// Every component and page has a story, or is listed below with the reason (a parent story renders it, or a follow-up issue tracks the missing story).

const SRC = join(__dirname, '..')
const ROOTS = ['components', 'pages']

/** Files without a sibling story: path (from ui/src, with /) -> why it has none: a parent story that really renders it, or a follow-up issue. Keep it short; a new component gets its own story instead. */
const ALLOWLIST: Record<string, string> = {
  'components/ui/index.tsx': 'the primitives, shown by components/ui/*.stories.tsx',
  'pages/chains/CancelRun.tsx': 'no story renders it yet (needs an expanded run), see #814',
  'pages/chains/ChainCard.tsx': 'rendered by pages/Chains.stories.tsx',
  'pages/chains/RunGroup.tsx': 'rendered by pages/Chains.stories.tsx',
  'pages/chains/StepDag.tsx': 'no story renders it yet (needs an expanded run), see #814',
  'pages/chains/StepDetail.tsx': 'no story renders it yet (needs a clicked step), see #814',
  'pages/chains/StepViews.tsx': 'no story renders it yet (needs an expanded run), see #814',
  'pages/sessions/EntryViews.tsx': 'rendered by pages/Sessions.stories.tsx',
  'pages/sessions/FleetPerformance.tsx': 'no story renders it yet (shown after clicking fleet comparison), see #814',
  'pages/sessions/KnightPicker.tsx': 'rendered by pages/Sessions.stories.tsx',
  'pages/sessions/KnightStatsBar.tsx': 'rendered by pages/Sessions.stories.tsx',
  'pages/sessions/SessionPicker.tsx': 'rendered by pages/Sessions.stories.tsx',
  'pages/sessions/ToolStatsBar.tsx': 'no story renders it yet (tools view only), see #814',
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
}

const rel = (f: string) => relative(SRC, f).split(sep).join('/')
const hasStory = (path: string) => existsSync(join(SRC, path.replace(/\.tsx$/, '.stories.tsx')))

const sources = ROOTS.flatMap((r) => walk(join(SRC, r)))
  .map(rel)
  .filter((p) => p.endsWith('.tsx') && !p.endsWith('.test.tsx') && !p.endsWith('.stories.tsx'))

describe('story coverage', () => {
  it('gives every component and page a story or an allowlist entry', () => {
    const missing = sources.filter((p) => !hasStory(p) && !(p in ALLOWLIST))
    expect(
      missing,
      `These files have no story:\n${missing.map((p) => `  ${p}`).join('\n')}\n` +
        'Add a sibling *.stories.tsx that shows the states (see CONTRIBUTING.md), or, if a parent story already renders it, ' +
        'add the file to ALLOWLIST in ui/src/test/storyCoverage.test.ts with a one-line reason.',
    ).toEqual([])
  })

  it('keeps the allowlist current', () => {
    const stale = Object.keys(ALLOWLIST).filter((p) => !sources.includes(p) || hasStory(p))
    expect(
      stale,
      `These ALLOWLIST entries in ui/src/test/storyCoverage.test.ts are stale (the file is gone or now has a story):\n${stale.map((p) => `  ${p}`).join('\n')}\nRemove them.`,
    ).toEqual([])
  })
})
