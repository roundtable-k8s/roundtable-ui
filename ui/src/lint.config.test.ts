import { ESLint } from 'eslint'
import path from 'path'

// Guards eslint.config.js: jsx-a11y applies to components and pages, storybook rules to stories.
const cwd = path.resolve(__dirname, '..')
const eslint = new ESLint({ cwd })

async function ruleIds(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath: path.join(cwd, filePath) })
  return result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId)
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
})
