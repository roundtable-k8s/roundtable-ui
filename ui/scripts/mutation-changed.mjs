#!/usr/bin/env node
// Mutation-test only the source files this branch changed (see CONTRIBUTING.md, "Mutation testing").
//   npm run test:mutation:changed            report only
//   MUTATION_BREAK=60 npm run test:mutation:changed   exit 1 when the score is below 60
// BASE_REF overrides the branch to diff against (default: origin/main, then main).
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, existsSync, rmSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const uiDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REPORT = resolve(uiDir, 'reports/mutation/mutation.json')
// Report only until the epic's test issues (#787) are merged and a baseline can be measured.
const BREAK = process.env.MUTATION_BREAK ? Number(process.env.MUTATION_BREAK) : null
if (BREAK !== null && !Number.isFinite(BREAK)) {
  console.error(`MUTATION_BREAK must be a number, got "${process.env.MUTATION_BREAK}".`)
  process.exit(2)
}

const git = (...args) => execFileSync('git', args, { cwd: uiDir, encoding: 'utf8' }).trim()

export function isMutable(file) {
  return (
    /^src\/(pages|components|hooks|lib)\/.+\.tsx?$/.test(file) &&
    !/\.(stories|test)\.tsx?$/.test(file) &&
    !/\.d\.ts$/.test(file) &&
    !file.includes('/__fixtures__/')
  )
}

function changedFiles() {
  const base = process.env.BASE_REF || ['origin/main', 'main'].find((r) => { try { git('rev-parse', '--verify', r); return true } catch { return false } })
  if (!base) throw new Error('no origin/main or main to diff against; set BASE_REF')
  const mergeBase = git('merge-base', base, 'HEAD')
  const root = git('rev-parse', '--show-toplevel')
  // Committed changes since the merge base plus uncommitted ones; deleted files are dropped.
  const names = git('diff', '--name-only', '--diff-filter=d', mergeBase).split('\n').filter(Boolean)
  return names.map((n) => relative(uiDir, resolve(root, n))).filter((f) => existsSync(resolve(uiDir, f)) && isMutable(f))
}

export const WHY = {
  ConditionalExpression: 'a branch condition can be forced and no test notices',
  EqualityOperator: 'a comparison boundary can change unnoticed',
  LogicalOperator: 'an && / || / ?? can be swapped unnoticed',
  BooleanLiteral: 'a flag or boolean can be flipped unnoticed',
  StringLiteral: 'a text, key or URL can change unnoticed',
  ArrayDeclaration: 'a list can be emptied unnoticed',
  ObjectLiteral: 'an object can be emptied unnoticed',
  BlockStatement: 'a whole block can be removed unnoticed',
  ArithmeticOperator: 'arithmetic can change unnoticed',
  UnaryOperator: 'a sign or negation can flip unnoticed',
  OptionalChaining: 'a null guard can be removed unnoticed',
  MethodExpression: 'a method call (filter, sort, slice...) can change unnoticed',
  ArrowFunction: 'a callback can be replaced by a no-op unnoticed',
  UpdateOperator: 'an increment can flip unnoticed',
  AssignmentOperator: 'an assignment operator can change unnoticed',
  Regex: 'a regular expression can change unnoticed',
}

export const clip = (s, n) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }

/** One row per surviving or unreached mutant: [file, line, change, why it matters, mutator], sorted by file and line. */
export function survivorRows(report) {
  const rows = []
  for (const [file, f] of Object.entries(report.files)) {
    const lines = f.source.split('\n')
    for (const m of f.mutants) {
      if (m.status !== 'Survived' && m.status !== 'NoCoverage') continue
      const orig = lines.slice(m.location.start.line - 1, m.location.end.line).join('\n')
      const original = m.location.start.line === m.location.end.line
        ? orig.slice(m.location.start.column - 1, m.location.end.column - 1) : orig
      const change = m.replacement === undefined ? m.mutatorName : `${clip(original, 28)} → ${clip(m.replacement, 28)}`
      const why = (m.status === 'NoCoverage' ? 'no test reaches this: ' : '') + (WHY[m.mutatorName] ?? `${m.mutatorName} change goes unnoticed`)
      rows.push([file, String(m.location.start.line), change, why, m.mutatorName])
    }
  }
  rows.sort((a, b) => a[0].localeCompare(b[0]) || Number(a[1]) - Number(b[1]))
  return rows
}

function printTable(report) {
  const rows = survivorRows(report)
  if (!rows.length) { console.log('\nNo surviving mutants.'); return }
  const head = ['file', 'line', 'change', 'why it matters']
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)))
  const fmt = (r) => head.map((_, i) => r[i].padEnd(w[i])).join('  ').trimEnd()
  console.log(`\nSurviving mutants (${rows.length}):\n`)
  console.log(fmt(head)); console.log(w.map((n) => '-'.repeat(n)).join('  '))
  for (const r of rows) console.log(fmt(r))
}

export function score(report) {
  const c = { Killed: 0, Timeout: 0, Survived: 0, NoCoverage: 0 }
  for (const f of Object.values(report.files)) for (const m of f.mutants) if (m.status in c) c[m.status]++
  const detected = c.Killed + c.Timeout
  const total = detected + c.Survived + c.NoCoverage
  return total === 0 ? null : (detected / total) * 100
}

function main() {
  const files = changedFiles()
  if (!files.length) { console.log('No changed source files under src/{pages,components,hooks,lib}; nothing to mutate.'); return 0 }
  console.log(`Mutating ${files.length} changed file(s):\n  ${files.join('\n  ')}\n`)
  // A report left by an earlier run (changed-files or full) must never be shown as this run's result.
  rmSync(REPORT, { force: true })
  const res = spawnSync(
    'npx',
    ['stryker', 'run', '--mutate', files.join(','), '--incrementalFile', 'reports/mutation/stryker-incremental-changed.json', ...process.argv.slice(2)],
    { cwd: uiDir, stdio: 'inherit' },
  )
  if (res.status !== 0 || !existsSync(REPORT)) { console.error('Stryker failed; no mutation report.'); return res.status || 1 }
  const report = JSON.parse(readFileSync(REPORT, 'utf8'))
  printTable(report)
  const s = score(report)
  console.log(`\nMutation score: ${s === null ? 'n/a (no mutants)' : s.toFixed(2) + '%'}  (HTML: reports/mutation/index.html, JSON: reports/mutation/mutation.json)`)
  if (BREAK !== null && s !== null && s < BREAK) { console.error(`Score is below the break threshold of ${BREAK}%.`); return 1 }
  if (BREAK === null) console.log('No break threshold set (MUTATION_BREAK); reporting only.')
  return 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main())
