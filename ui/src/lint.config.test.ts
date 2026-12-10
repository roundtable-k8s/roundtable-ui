import { ESLint } from 'eslint'
import path from 'path'

// Guards eslint.config.js: jsx-a11y applies to components and pages, storybook rules to stories.
const cwd = path.resolve(__dirname, '..')
const eslint = new ESLint({ cwd })

async function ruleIds(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath: path.join(cwd, filePath) })
  return result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId)
}

// Any severity: for rules that are 'warn' while debt remains (see eslint.config.js).
async function messages(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath: path.join(cwd, filePath) })
  return result.messages.map((m) => `${m.ruleId}: ${m.message}`).join('\n')
}

const img = 'export function X() { return <img src="a.png" /> }\n'

// Linting is slow under a parallel test run; allow it time.
describe('eslint config', { timeout: 60_000 }, () => {
  it('enforces jsx-a11y on components, primitives and pages', async () => {
    expect(await ruleIds(img, 'src/components/LintProbe.tsx')).toContain('jsx-a11y/alt-text')
    expect(await ruleIds(img, 'src/components/ui/LintProbe.tsx')).toContain('jsx-a11y/alt-text')
    expect(await ruleIds(img, 'src/pages/LintProbe.tsx')).toContain('jsx-a11y/alt-text')
  })

  it('enforces storybook rules on stories', async () => {
    const story = "export const Primary = {}\n"
    expect(await ruleIds(story, 'src/components/LintProbe.stories.tsx')).toContain('storybook/default-exports')
  })

  it('parses hooks and lib', async () => {
    expect(await ruleIds('export const n: number = 1\n', 'src/hooks/lintProbe.ts')).toEqual([])
    expect(await ruleIds('export const n: number = 1\n', 'src/lib/lintProbe.ts')).toEqual([])
  })

  it('errors on raw <table> and role="tablist" outside the primitives', async () => {
    const table = 'export function X() { return <table><tbody /></table> }\n'
    expect(await ruleIds(table, 'src/pages/LintProbe.tsx')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(table, 'src/components/LintProbe.tsx')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(table, 'src/components/ui/LintProbe.tsx')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(table, 'src/pages/LintProbe.stories.tsx')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(table, 'src/components/ui/DataTable.tsx')).not.toContain('guard/no-restricted-syntax')
    const tabs = 'export function X() { return <div role="tablist" /> }\n'
    expect(await ruleIds(tabs, 'src/pages/LintProbe.tsx')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(tabs, 'src/components/LintProbe.tsx')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(tabs, 'src/components/ui/Tabs.tsx')).not.toContain('guard/no-restricted-syntax')
  })

  it('errors on Tailwind class-name assertions in tests, except files in the debt list', async () => {
    const has = "it('x', () => { expect(el).toHaveClass('bg-red-500') })\n"
    const contain = "it('x', () => { expect(el.className).toContain('text-sm') })\n"
    const fine = "it('x', () => { expect(el).toHaveClass('selected', 'block-quote'); expect(el.className).toContain('hidden-row') })\n"
    expect(await ruleIds(has, 'src/pages/LintProbe.test.tsx')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(contain, 'src/components/LintProbe.test.tsx')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(contain, 'src/hooks/lintProbe.test.tsx')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(fine, 'src/pages/LintProbe.test.tsx')).not.toContain('guard/no-restricted-syntax')
    // Debt files only warn.
    expect(await ruleIds(has, 'src/components/ui/DataTable.test.tsx')).not.toContain('guard/no-restricted-syntax')
    expect(await messages(has, 'src/components/ui/DataTable.test.tsx')).toContain('Tailwind class names')
  })

  it('errors on `as` casts on fixtures but not `as const` or satisfies', async () => {
    const cast = 'export const a = { id: 1 } as Thing\n'
    expect(await ruleIds(cast, 'src/test/fixtures/lintProbe.ts')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(cast, 'src/test/fixtures/pageApi.ts')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(cast, 'src/lib/__fixtures__/lintProbe.ts')).toContain('guard/no-restricted-syntax')
    const ok = 'export const a = { id: 1 } as const\nexport const b = { id: 1 } satisfies Thing\n'
    expect(await ruleIds(ok, 'src/test/fixtures/lintProbe.ts')).not.toContain('guard/no-restricted-syntax')
  })

  it('errors on vi.mock of a data hook outside the allowlist', async () => {
    const mock = "vi.mock('../hooks/useFleet', () => ({ useFleet: () => ({}) }))\nit('x', () => { expect(1).toBe(1) })\n"
    expect(await ruleIds(mock, 'src/pages/LintProbe.test.tsx')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(mock, 'src/pages/Live.newThing.test.tsx')).toContain('guard/no-restricted-syntax')
    expect(await ruleIds(mock, 'src/pages/Live.test.tsx')).not.toContain('guard/no-restricted-syntax')
    expect(await ruleIds(mock, 'src/components/ui/DataTable.test.tsx')).toContain('guard/no-restricted-syntax')
    const api = "vi.mock('../lib/api', () => ({}))\nit('x', () => { expect(1).toBe(1) })\n"
    expect(await ruleIds(api, 'src/pages/LintProbe.test.tsx')).not.toContain('guard/no-restricted-syntax')
  })

  it('requires an assertion in tests and in story play functions', async () => {
    expect(await ruleIds("it('x', () => { const a = 1 })\n", 'src/pages/LintProbe.test.tsx')).toContain('vitest/expect-expect')
    expect(await ruleIds("it('x', () => { expect(1).toBe(1) })\n", 'src/pages/LintProbe.test.tsx')).not.toContain('vitest/expect-expect')
    const bad = "export default {}\nexport const A = { play: async () => { await go() } }\n"
    const good = "export default {}\nexport const A = { play: async () => { await expect(1).toBe(1) } }\n"
    expect(await messages(bad, 'src/components/LintProbe.stories.tsx')).toContain('play function')
    expect(await messages(good, 'src/components/LintProbe.stories.tsx')).not.toContain('play function')
  })
})
