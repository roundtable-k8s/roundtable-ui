#!/usr/bin/env node
// Turns a finished full mutation run (reports/mutation/mutation.json) into what the weekly
// cluster run hands on (see CONTRIBUTING.md, "Mutation testing"):
//   summary.md     the score, the change since the last run, the history and the files with
//                  the most survivors; the body of the tracking issue
//   summary.json   the same as data, with one entry per file below the target score
//   issues/*.md    one groomed issue body per file below the target score, ready to file as it is
//   node scripts/mutation-report.mjs --out <dir> [--history <file.jsonl>] [mutation.json]
// --history names a file this script appends one line per run to; without it there is no
// trend. COMMIT and RUN_DATE (YYYY-MM-DD, default today) are named in the text.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { survivorRows } from './mutation-changed.mjs'

const uiDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TOP = 25
const HISTORY_ROWS = 12
// GitHub cuts an issue body at 65,536 characters; a file with more rows than this names the rest by count.
const MAX_ROWS = 150
export const TRACKING_TITLE = 'Mutation testing: score'
// A file at or above this score gets no issue: the last few survivors cost more review rounds than they are worth.
export const TARGET_SCORE = 90

const pct = (c) => {
  const detected = c.Killed + c.Timeout
  const all = detected + c.Survived + c.NoCoverage
  return all === 0 ? null : (detected / all) * 100
}
const show = (s) => (s === null || s === undefined ? 'n/a' : `${s.toFixed(2)}%`)
const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/`/g, "'")

/** Counts per file and in total. Files are sorted by undetected mutants, most first. */
export function tally(report) {
  const total = { Killed: 0, Timeout: 0, Survived: 0, NoCoverage: 0 }
  const files = []
  for (const [file, f] of Object.entries(report.files)) {
    const c = { Killed: 0, Timeout: 0, Survived: 0, NoCoverage: 0 }
    for (const m of f.mutants) if (m.status in c) { c[m.status]++; total[m.status]++ }
    files.push({ file, ...c, undetected: c.Survived + c.NoCoverage, score: pct(c) })
  }
  files.sort((a, b) => b.undetected - a.undetected || a.file.localeCompare(b.file))
  return { total, score: pct(total), files }
}

/** The marker a filed issue carries, so the next run finds it and does not file the file twice. */
export const marker = (file) => `<!-- mutation-survivors: ${file} -->`
export const issueTitle = (file) => `test(ui): catch the surviving mutants in ${file}`
export const slug = (file) => file.replace(/^src\//, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** A groomed issue for one file: the rows are [file, line, change, why, mutator]. */
export function issueBody(f, rows, { commit, date } = {}) {
  const shown = rows.slice(0, MAX_ROWS)
  const from = [date && `of ${date}`, commit && `on commit \`${commit.slice(0, 7)}\``].filter(Boolean).join(' ')
  return [
    marker(f.file),
    '## Goal',
    '',
    `A wrong change to \`${f.file}\` fails a test. Today ${f.undetected} deliberate changes to it go unnoticed (mutation score ${show(f.score)}).`,
    '',
    '## Context',
    '',
    `- Found by the full mutation run${from ? ` ${from}` : ''}. How to read a survivor and which ones are acceptable: CONTRIBUTING.md, "Mutation testing".`,
    `- To repeat it for this file: \`cd ui && timeout 900 npx stryker run --mutate ${f.file} --concurrency 2\`. It takes a few minutes; with other work on the machine, longer. Let it finish: a run that is stopped early reports nothing. \`reports/mutation/mutation.json\` and the HTML report next to it show each original and changed line.`,
    `- Reached by a test that does not notice the change: ${f.Survived}. In code no test reaches: ${f.NoCoverage}.`,
    '',
    '| Line | Change | Why it matters | Mutator |',
    '|---:|---|---|---|',
    ...shown.map((r) => `| ${r[1]} | ${cell(r[2])} | ${cell(r[3])} | ${cell(r[4])} |`),
    ...(rows.length > shown.length ? ['', `${rows.length - shown.length} more rows are in the HTML report.`] : []),
    '',
    '## Tasks',
    '',
    '- [ ] For each row, write or tighten a test that fails when the change is made. Assert through what a user sees or what the code returns, not through a class name or a mock of the logic.',
    '- [ ] Where a change has no behaviour to check (CONTRIBUTING.md, "Acceptable survivors"), say so in the source instead: `// Stryker disable next-line <Mutator>: <reason>` above the line. Later runs then skip it.',
    `- [ ] Run the command above once when the tests are written, and once more after each round of review changes. Put the score and the survivors that are left (line, change) in the pull request body.`,
    '',
    '## Acceptance criteria',
    '',
    `- The file's mutation score is ${TARGET_SCORE}% or higher, by the run in the pull request body. The survivors that are left are listed there; the next full run reports them again if the file falls below ${TARGET_SCORE}%.`,
    '- `npm test` and `npm run lint` pass.',
    '',
    '## Review',
    '',
    '- Review the tests and the disable reasons against the score and the survivor list in the pull request body. Do not run Stryker again to check them.',
    `- At ${TARGET_SCORE}% or higher, ask for changes only for a test that asserts nothing a user sees or the code returns, or a disable comment whose reason is wrong. Do not ask for the last survivors.`,
    '',
    '## Out of scope',
    '',
    '- Changing what the file does.',
    '- Other files, even when the same gap shows there: each has its own issue.',
    '',
  ].join('\n')
}

/** The tracking issue's body. `history` is the earlier runs, oldest first, without this one. */
export function summary(t, history, { commit, date } = {}) {
  const prev = history.at(-1)
  const delta = prev && prev.score !== null && t.score !== null ? t.score - prev.score : null
  const withSurvivors = t.files.filter((f) => f.undetected > 0)
  const out = [`**Mutation score: ${show(t.score)}**`]
  if (delta !== null) {
    const word = delta > 0.005 ? `up ${delta.toFixed(2)} points` : delta < -0.005 ? `down ${Math.abs(delta).toFixed(2)} points` : 'unchanged'
    out.push('', `${delta < -0.005 ? 'Regression: ' : ''}${word} since the run of ${prev.date} (${show(prev.score)}).`)
  }
  out.push(
    '',
    `${t.total.Killed + t.total.Timeout} changes detected (${t.total.Killed} by a failing test, ${t.total.Timeout} by a timeout), ` +
      `${t.total.Survived} survived and ${t.total.NoCoverage} are in code no test reaches. ${withSurvivors.length} of ${t.files.length} files have survivors.`,
    '',
    '### History',
    '',
    '| Run | Commit | Score | Survived | No test reaches it |',
    '|---|---|---:|---:|---:|',
    ...[...history, { date, commit, score: t.score, survived: t.total.Survived, noCoverage: t.total.NoCoverage }]
      .slice(-HISTORY_ROWS).reverse()
      .map((h) => `| ${h.date ?? ''} | ${h.commit ? `\`${h.commit.slice(0, 7)}\`` : ''} | ${show(h.score)} | ${h.survived} | ${h.noCoverage} |`),
    '',
  )
  if (withSurvivors.length) {
    const top = withSurvivors.slice(0, TOP)
    out.push(`### Files with the most survivors (${top.length} of ${withSurvivors.length})`, '', '| File | Survived | No test reaches it | Score |', '|---|---:|---:|---:|')
    for (const f of top) out.push(`| \`${f.file}\` | ${f.Survived} | ${f.NoCoverage} | ${show(f.score)} |`)
    out.push('')
  } else {
    out.push('No surviving mutants.', '')
  }
  out.push(`This issue is rewritten by each full run on the cluster. Each file below ${TARGET_SCORE}% gets its own issue. How to read a survivor: CONTRIBUTING.md, "Mutation testing".`, '')
  return out.join('\n')
}

export function readHistory(path) {
  if (!path || !existsSync(path)) return []
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
}

/** Writes summary.md, summary.json and issues/*.md into outDir and returns the summary data. */
export function writeReport(report, outDir, { historyPath, commit, date } = {}) {
  const t = tally(report)
  const history = readHistory(historyPath)
  const rowsByFile = new Map()
  for (const r of survivorRows(report)) rowsByFile.set(r[0], [...(rowsByFile.get(r[0]) ?? []), r])
  // Bodies of an earlier run must not be filed as this run's.
  rmSync(resolve(outDir, 'issues'), { recursive: true, force: true })
  mkdirSync(resolve(outDir, 'issues'), { recursive: true })
  const files = []
  for (const f of t.files.filter((x) => x.undetected > 0 && x.score < TARGET_SCORE)) {
    const body = `issues/${slug(f.file)}.md`
    writeFileSync(resolve(outDir, body), issueBody(f, rowsByFile.get(f.file) ?? [], { commit, date }))
    files.push({ file: f.file, survived: f.Survived, noCoverage: f.NoCoverage, score: f.score, title: issueTitle(f.file), marker: marker(f.file), body })
  }
  const prev = history.at(-1) ?? null
  const data = {
    date, commit: commit ?? null, score: t.score, previousScore: prev ? prev.score : null,
    regression: prev !== null && prev.score !== null && t.score !== null && t.score < prev.score - 0.005,
    detected: t.total.Killed + t.total.Timeout, survived: t.total.Survived, noCoverage: t.total.NoCoverage,
    trackingTitle: TRACKING_TITLE, files,
  }
  writeFileSync(resolve(outDir, 'summary.md'), summary(t, history, { commit, date }))
  writeFileSync(resolve(outDir, 'summary.json'), `${JSON.stringify(data, null, 2)}\n`)
  if (historyPath) {
    mkdirSync(dirname(historyPath), { recursive: true })
    appendFileSync(historyPath, `${JSON.stringify({ date, commit: commit ?? null, score: t.score, survived: t.total.Survived, noCoverage: t.total.NoCoverage })}\n`)
  }
  return data
}

function main(argv) {
  const opts = { out: null, history: null, report: resolve(uiDir, 'reports/mutation/mutation.json') }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') opts.out = argv[++i]
    else if (argv[i] === '--history') opts.history = argv[++i]
    else if (argv[i].startsWith('--')) { console.error(`unknown option ${argv[i]}`); return 2 }
    else opts.report = resolve(argv[i])
  }
  if (!opts.out) { console.error('usage: mutation-report.mjs --out <dir> [--history <file.jsonl>] [mutation.json]'); return 2 }
  const report = JSON.parse(readFileSync(opts.report, 'utf8'))
  const date = process.env.RUN_DATE || new Date().toISOString().slice(0, 10)
  const data = writeReport(report, resolve(opts.out), { historyPath: opts.history ? resolve(opts.history) : null, commit: process.env.COMMIT || null, date })
  console.log(`Mutation score ${show(data.score)}; ${data.files.length} files below ${TARGET_SCORE}%; report in ${resolve(opts.out)}`)
  return 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
