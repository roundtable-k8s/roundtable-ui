import { ESLint } from 'eslint'
import path from 'path'

// Makes lint errors fail `npm test` (and so the required build check). Lints the same directories
// as `npm run lint` in a single cached ESLint run and lists every error with file, line and rule.
const cwd = path.resolve(__dirname, '..')
const LINT_DIRS = ['src/pages', 'src/components', 'src/hooks', 'src/lib', 'src/test']

describe('eslint', () => {
  it('reports no errors in the directories npm run lint covers', { timeout: 300_000 }, async () => {
    const eslint = new ESLint({
      cwd,
      cache: true,
      cacheLocation: path.join(cwd, 'node_modules/.cache/eslint/test-lint'),
    })
    const results = await eslint.lintFiles(LINT_DIRS)
    const errors = results.flatMap((r) =>
      r.messages
        .filter((m) => m.severity === 2)
        .map((m) => `${path.relative(cwd, r.filePath)}:${m.line}:${m.column} ${m.ruleId ?? 'parse-error'} ${m.message}`),
    )
    expect(errors, `ESLint errors:\n${errors.join('\n')}`).toEqual([])
  })
})
