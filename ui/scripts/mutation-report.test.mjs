import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TARGET_SCORE, issueBody, issueTitle, marker, readHistory, slug, summary, tally, writeReport } from './mutation-report.mjs'

const mutant = (status, line, extra = {}) => ({
  status, mutatorName: 'ConditionalExpression', replacement: 'false',
  location: { start: { line, column: 5 }, end: { line, column: 9 } }, ...extra,
})
const source = ['if (a | b) {', '  run()', '}', 'done()'].join('\n')
const report = {
  files: {
    'src/lib/clean.ts': { source, mutants: [mutant('Killed', 1), mutant('Timeout', 2)] },
    'src/pages/Weak.tsx': { source, mutants: [mutant('Killed', 1), mutant('Survived', 1), mutant('NoCoverage', 4), mutant('Ignored', 2)] },
    'src/lib/worse.ts': { source, mutants: [mutant('Survived', 1), mutant('Survived', 2), mutant('Survived', 4)] },
  },
}

describe('tally', () => {
  it('counts killed and timed out as detected and leaves ignored mutants out', () => {
    const t = tally(report)
    expect(t.total).toEqual({ Killed: 2, Timeout: 1, Survived: 4, NoCoverage: 1 })
    expect(t.score).toBeCloseTo(37.5)
  })
  it('puts the file with the most undetected mutants first', () => {
    expect(tally(report).files.map((f) => [f.file, f.undetected])).toEqual([['src/lib/worse.ts', 3], ['src/pages/Weak.tsx', 2], ['src/lib/clean.ts', 0]])
  })
  it('has no score for a file with no countable mutants', () => {
    expect(tally({ files: { 'src/a.ts': { source, mutants: [mutant('Ignored', 1)] } } }).score).toBeNull()
  })
})

describe('issue for one file', () => {
  const f = tally(report).files[1]
  const rows = [['src/pages/Weak.tsx', '1', 'a | b → false', 'a `flag` can flip', 'ConditionalExpression']]
  it('carries the marker, the counts, the command and the disable-comment way out', () => {
    const body = issueBody(f, rows, { commit: '0123456789', date: '2026-12-18' })
    expect(body.startsWith(`${marker('src/pages/Weak.tsx')}\n## Goal`)).toBe(true)
    expect(body).toContain('Today 2 deliberate changes to it go unnoticed (mutation score 33.33%)')
    expect(body).toContain('of 2026-12-18 on commit `0123456`')
    expect(body).toContain('timeout 900 npx stryker run --mutate src/pages/Weak.tsx --concurrency 2')
    expect(body).toContain("The file's mutation score is 90% or higher")
    expect(body).toContain('Do not run Stryker again')
    expect(body).toContain('// Stryker disable next-line <Mutator>: <reason>')
    for (const h of ['## Goal', '## Context', '## Tasks', '## Acceptance criteria', '## Review', '## Out of scope']) expect(body).toContain(h)
  })
  it('keeps a pipe or a backtick in the code from breaking the table', () => {
    expect(issueBody(f, rows)).toContain("| 1 | a \\| b → false | a 'flag' can flip | ConditionalExpression |")
  })
  it('names the rows it leaves out of a very long table', () => {
    const many = Array.from({ length: 153 }, (_, i) => ['src/pages/Weak.tsx', String(i + 1), 'x → y', 'why', 'StringLiteral'])
    const body = issueBody(f, many)
    expect(body).toContain('3 more rows are in the HTML report.')
    expect(body.split('\n').filter((l) => l.endsWith('| StringLiteral |'))).toHaveLength(150)
  })
  it('names the file in the title and in a file-safe slug', () => {
    expect(issueTitle('src/pages/Weak.tsx')).toBe('test(ui): catch the surviving mutants in src/pages/Weak.tsx')
    expect(slug('src/pages/chains/Run.detail.tsx')).toBe('pages-chains-Run-detail-tsx')
  })
})

describe('summary', () => {
  const t = tally(report)
  it('has no comparison on the first run', () => {
    const md = summary(t, [], { commit: 'abcdef012', date: '2026-12-18' })
    expect(md.startsWith('**Mutation score: 37.50%**')).toBe(true)
    expect(md).not.toMatch(/since the run of/)
    expect(md).toContain('| 2026-12-18 | `abcdef0` | 37.50% | 4 | 1 |')
    expect(md).toContain('2 of 3 files have survivors')
  })
  it('calls a lower score a regression and names the run it compares with', () => {
    const md = summary(t, [{ date: '2026-12-11', commit: '1111111', score: 40, survived: 3, noCoverage: 1 }], { date: '2026-12-18' })
    expect(md).toContain('Regression: down 2.50 points since the run of 2026-12-11 (40.00%).')
  })
  it('reports a higher and an equal score without the word regression', () => {
    const up = summary(t, [{ date: '2026-12-11', score: 30, survived: 5, noCoverage: 1 }], { date: '2026-12-18' })
    expect(up).toContain('up 7.50 points since the run of 2026-12-11')
    expect(up).not.toContain('Regression')
    expect(summary(t, [{ date: '2026-12-11', score: 37.5, survived: 4, noCoverage: 1 }], {})).toContain('unchanged since the run of 2026-12-11')
  })
  it('lists the newest run first and keeps twelve', () => {
    const history = Array.from({ length: 14 }, (_, i) => ({ date: `2026-09-${String(i + 1).padStart(2, '0')}`, score: 10 + i, survived: 1, noCoverage: 0 }))
    const lines = summary(t, history, { date: '2026-12-18' }).split('\n').filter((l) => /^\| 2026-/.test(l))
    expect(lines).toHaveLength(12)
    expect(lines[0]).toMatch(/^\| 2026-12-18 /)
    expect(lines.at(-1)).toMatch(/^\| 2026-09-04 /)
  })
  it('says so when nothing survived', () => {
    expect(summary(tally({ files: { 'src/a.ts': { source, mutants: [mutant('Killed', 1)] } } }), [], {})).toContain('No surviving mutants.')
  })
})

describe('writeReport', () => {
  let dir
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'mutation-report-')) })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  it('writes the summary, the data and one issue body per file with survivors', () => {
    const data = writeReport(report, dir, { commit: 'abcdef012', date: '2026-12-18' })
    expect(readdirSync(join(dir, 'issues')).sort()).toEqual(['lib-worse-ts.md', 'pages-Weak-tsx.md'])
    expect(data.files.map((f) => f.file)).toEqual(['src/lib/worse.ts', 'src/pages/Weak.tsx'])
    expect(data.files[0]).toMatchObject({ survived: 3, noCoverage: 0, body: 'issues/lib-worse-ts.md', marker: marker('src/lib/worse.ts'), title: issueTitle('src/lib/worse.ts') })
    expect(JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'))).toEqual(data)
    expect(readFileSync(join(dir, 'summary.md'), 'utf8')).toContain('**Mutation score: 37.50%**')
    const body = readFileSync(join(dir, 'issues/pages-Weak-tsx.md'), 'utf8')
    expect(body).toContain('| 1 | a \\| → false |')
    expect(body).toContain('| 4 | () → false | no test reaches this: a branch condition can be forced and no test notices | ConditionalExpression |')
  })
  it('appends each run to the history and compares with the one before', () => {
    const history = join(dir, 'state/history.jsonl')
    const first = writeReport(report, dir, { historyPath: history, date: '2026-12-11', commit: '1111111' })
    expect(first).toMatchObject({ previousScore: null, regression: false })
    const worse = { files: { ...report.files, 'src/lib/new.ts': { source, mutants: [mutant('Survived', 1)] } } }
    const second = writeReport(worse, dir, { historyPath: history, date: '2026-12-18', commit: '2222222' })
    expect(second.previousScore).toBeCloseTo(37.5)
    expect(second.regression).toBe(true)
    expect(readHistory(history).map((h) => h.date)).toEqual(['2026-12-11', '2026-12-18'])
  })
  it('removes the issue bodies of an earlier run', () => {
    writeFileSync(join(dir, 'placeholder'), '')
    writeReport(report, dir, {})
    writeReport({ files: { 'src/lib/clean.ts': report.files['src/lib/clean.ts'] } }, dir, {})
    expect(readdirSync(join(dir, 'issues'))).toEqual([])
  })
  it('reads no history from a missing file', () => {
    expect(readHistory(join(dir, 'none.jsonl'))).toEqual([])
    expect(readHistory(null)).toEqual([])
  })
})

describe('target score', () => {
  it('files no issue for a file at or above the target, however many survivors it has', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mut-target-'))
    const near = { source, mutants: [...Array.from({ length: 9 }, () => mutant('Killed', 1)), mutant('Survived', 1)] }
    const under = { source, mutants: [...Array.from({ length: 8 }, () => mutant('Killed', 1)), mutant('Survived', 1), mutant('NoCoverage', 1)] }
    const data = writeReport({ files: { 'src/lib/near.ts': near, 'src/lib/under.ts': under } }, dir, {})
    expect(TARGET_SCORE).toBe(90)
    expect(data.files.map((f) => f.file)).toEqual(['src/lib/under.ts'])
    expect(readdirSync(join(dir, 'issues'))).toEqual(['lib-under-ts.md'])
  })
})
