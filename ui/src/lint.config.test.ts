import { ESLint } from 'eslint'
import path from 'path'

// Guards eslint.config.js: jsx-a11y applies to components and pages, storybook rules to stories.
const cwd = path.resolve(__dirname, '..')
const eslint = new ESLint({ cwd })

async function ruleIds(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath: path.join(cwd, filePath) })
  return result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId)
}

// Any severity: some rules are 'warn' while violations remain (see eslint.config.js).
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

  it('forbids raw <table> and role="tablist" outside the primitives', async () => {
    const table = 'export function X() { return <table><tbody /></table> }\n'
    expect(await messages(table, 'src/pages/LintProbe.tsx')).toContain('DataTable')
    expect(await messages(table, 'src/components/ui/LintProbe.tsx')).toContain('DataTable')
    expect(await messages(table, 'src/components/ui/DataTable.tsx')).not.toContain('DataTable')
    const tabs = 'export function X() { return <div role="tablist" /> }\n'
    expect(await messages(tabs, 'src/pages/LintProbe.tsx')).toContain('Tabs primitive')
    expect(await messages(tabs, 'src/components/ui/Tabs.tsx')).not.toContain('Tabs primitive')
  })

  it('flags Tailwind class-name assertions in tests', async () => {
    const has = "it('x', () => { expect(el).toHaveClass('bg-red-500') })\n"
    const contain = "it('x', () => { expect(el.className).toContain('text-sm') })\n"
    const fine = "it('x', () => { expect(el).toHaveClass('selected'); expect(el.className).toContain('selected') })\n"
    expect(await messages(has, 'src/pages/LintProbe.test.tsx')).toContain('Tailwind class names')
    expect(await messages(contain, 'src/components/LintProbe.test.tsx')).toContain('Tailwind class names')
    expect(await messages(fine, 'src/pages/LintProbe.test.tsx')).not.toContain('Tailwind class names')
  })

  it('flags `as` casts on fixtures but not `as const` or satisfies', async () => {
    const cast = 'export const a = { id: 1 } as Thing\n'
    expect(await messages(cast, 'src/test/fixtures/lintProbe.ts')).toContain('satisfies')
    expect(await messages(cast, 'src/lib/__fixtures__/lintProbe.ts')).toContain('satisfies')
    const ok = 'export const a = { id: 1 } as const\nexport const b = { id: 1 } satisfies Thing\n'
    expect(await messages(ok, 'src/test/fixtures/lintProbe.ts')).not.toContain('satisfies')
  })

  it('flags vi.mock of a data hook outside the allowlist', async () => {
    const mock = "vi.mock('../hooks/useFleet', () => ({ useFleet: () => ({}) }))\nit('x', () => { expect(1).toBe(1) })\n"
    expect(await messages(mock, 'src/pages/LintProbe.test.tsx')).toContain('data hook')
    expect(await messages(mock, 'src/pages/Live.test.tsx')).not.toContain('data hook')
    const api = "vi.mock('../lib/api', () => ({}))\nit('x', () => { expect(1).toBe(1) })\n"
    expect(await messages(api, 'src/pages/LintProbe.test.tsx')).not.toContain('data hook')
  })

  it('requires an assertion in tests and in story play functions', async () => {
    expect(await messages("it('x', () => { const a = 1 })\n", 'src/pages/LintProbe.test.tsx')).toContain('vitest/expect-expect')
    expect(await messages("it('x', () => { expect(1).toBe(1) })\n", 'src/pages/LintProbe.test.tsx')).not.toContain('vitest/expect-expect')
    const bad = "export default {}\nexport const A = { play: async () => { await go() } }\n"
    const good = "export default {}\nexport const A = { play: async () => { await expect(1).toBe(1) } }\n"
    expect(await messages(bad, 'src/components/LintProbe.stories.tsx')).toContain('play function')
    expect(await messages(good, 'src/components/LintProbe.stories.tsx')).not.toContain('play function')
  })
})
