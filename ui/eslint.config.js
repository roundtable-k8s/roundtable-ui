import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import storybook from 'eslint-plugin-storybook'
import vitest from '@vitest/eslint-plugin'

// Rules left at 'warn' are tracked debt: existing violations that were more than a few lines to
// fix. Fix them and move the rule back to 'error'; never disable a rule wholesale. Currently none.
const a11yDebt = {}

const parser = { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } }

// Class-name assertions still exist in tests (#801 is not finished), so the test rules warn. Move to
// 'error' once `npx eslint src` reports none.
const testRuleLevel = 'warn'

const TAILWIND = '^((sm|md|lg|xl|hover|focus|dark):)*-?(bg|text|border|p|px|py|m|mx|my|mt|mb|ml|mr|pt|pb|pl|pr|flex|grid|gap|w|h|min-w|max-w|min-h|max-h|rounded|ring|font|opacity|space-x|space-y|items|justify|overflow|shadow|animate|truncate|hidden|block|inline|absolute|relative|fixed)(-|$)'

const rawButton = {
  selector: "JSXOpeningElement[name.name='button']",
  message: 'Use the shared Button from components/ui (or CopyButton/RefreshButton) instead of a raw <button>.',
}
const markupPrimitives = [
  {
    selector: "JSXOpeningElement[name.name='table']",
    message: 'Use DataTable from components/ui instead of a raw <table> (and Badge instead of a hand-rolled badge).',
  },
  {
    selector: "JSXAttribute[name.name='role'][value.value='tablist']",
    message: 'Use the Tabs primitive from components/ui instead of a hand-rolled role="tablist".',
  },
]
const classAssertions = [
  {
    selector: `CallExpression[callee.property.name='toHaveClass'] > Literal[value=/${TAILWIND}/]`,
    message: 'Do not assert Tailwind class names. Assert what the user sees: role, text, aria state, or a data attribute.',
  },
  {
    selector: `CallExpression[callee.property.name='toContain'] > Literal[value=/${TAILWIND}/]`,
    message: 'Do not assert Tailwind class names (toContain on a className). Assert role, text, aria state, or a data attribute.',
  },
]
const hookMock = {
  selector: "CallExpression[callee.object.name='vi'][callee.property.name='mock'] > Literal:first-child[value=/hooks\\/use/]",
  message: 'Do not vi.mock a data hook: stub the request (fetch/apiGet) so the page\'s request is made and asserted. Existing cases are in hookMockAllowlist in eslint.config.js.',
}
const fixtureCast = {
  selector: ":matches(Program > VariableDeclaration, Program > ExportNamedDeclaration > VariableDeclaration) > VariableDeclarator > TSAsExpression:not([typeAnnotation.typeName.name='const'])",
  message: 'Do not cast a fixture with `as`: it switches off the compiler check against the response type. Use `satisfies Type` or a typed declaration.',
}
const playWithoutExpect = {
  selector: "Property[key.name='play']:not(:has(CallExpression[callee.name='expect']))",
  message: 'A story play function must contain at least one expect(...).',
}

// vi.mock of a data hook in a test, tracked debt (#790 removes these). Add nothing here without a
// reason; shrink it.
const hookMockAllowlist = [
  { files: ['src/App.test.tsx'], reason: 'App shell test stubs the socket/poll hooks so routing is tested without a gateway' },
  { files: ['src/components/KnightCardSection.test.tsx', 'src/components/KnightIsolationSection.test.tsx'], reason: 'useKnightSession stubbed; session data comes from a poller (#790)' },
  { files: ['src/components/TaskActivityPanel.test.tsx'], reason: 'useWebSocket stubbed to push events deterministically' },
  { files: ['src/pages/Architecture.test.tsx', 'src/pages/Dashboard.test.tsx', 'src/pages/Fleet*.test.tsx', 'src/pages/Live*.test.tsx', 'src/pages/Sessions*.test.tsx', 'src/pages/Tasks.test.tsx'], reason: 'useFleet/useCards/useKnightLoad/useWebSocket stubbed wholesale (#790)' },
  { files: ['src/pages/Chains.test.tsx', 'src/pages/Running.test.tsx'], reason: 'useWebSocket/useRunning stubbed to drive live state (#790)' },
  { files: ['src/pages/Missions.test.tsx', 'src/pages/RoundTables.test.tsx', 'src/pages/Runs.test.tsx', 'src/pages/ScheduleForm.test.tsx'], reason: 'useMissions/usePolledFetch/useTables/useCards stubbed (#790)' },
]

export default [
  { ignores: ['dist/**', 'storybook-static/**', 'node_modules/**'] },
  // Every linted file is TypeScript. Existing inline react-hooks disables must resolve; no hooks
  // rules are enabled here.
  {
    files: ['src/**/*.{ts,tsx}'],
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    plugins: { 'react-hooks': reactHooks },
    languageOptions: parser,
  },
  // Pages and components compose from the shared primitives (src/components/ui). Raw <button> elements
  // that are not buttons in the design sense (rows, tabs, chips, disclosure headers) carry an inline
  // disable with a reason. Warning only.
  {
    files: ['src/pages/**/*.tsx', 'src/components/**/*.tsx'],
    ignores: ['src/pages/**/*.test.tsx', 'src/components/ui/**', 'src/components/**/*.stories.tsx', 'src/components/**/*.test.tsx'],
    rules: { 'no-restricted-syntax': ['warn', rawButton, ...markupPrimitives] },
  },
  // The primitives themselves: DataTable and Tabs own the raw markup, everything else in ui/ uses them.
  {
    files: ['src/components/ui/**/*.tsx'],
    ignores: ['src/components/ui/DataTable.tsx', 'src/components/ui/Tabs.tsx', 'src/components/**/*.stories.tsx', 'src/components/**/*.test.tsx'],
    rules: { 'no-restricted-syntax': ['error', ...markupPrimitives] },
  },
  // Tests assert behaviour (roles, text, state), not Tailwind class names; and they do not replace a
  // data hook wholesale, so the page's request is made and asserted. The remaining cases are the
  // allowlist below.
  {
    files: ['src/**/*.test.tsx'],
    ignores: ['src/hooks/**', 'src/lib/**'],
    rules: { 'no-restricted-syntax': [testRuleLevel, ...classAssertions, hookMock] },
  },
  {
    files: ['src/hooks/**/*.test.tsx', 'src/lib/**/*.test.tsx'],
    rules: { 'no-restricted-syntax': [testRuleLevel, ...classAssertions] },
  },
  // Allowlist for vi.mock of a data hook (#790 shrinks it). Each entry: files + reason.
  ...hookMockAllowlist.map(({ files }) => ({
    files,
    rules: { 'no-restricted-syntax': [testRuleLevel, ...classAssertions] },
  })),
  // Fixtures are checked against the response type: `satisfies` or a typed declaration, never `as`.
  {
    files: ['src/test/fixtures/**/*.{ts,tsx}', 'src/lib/__fixtures__/**/*.{ts,tsx}'],
    rules: { 'no-restricted-syntax': ['error', fixtureCast] },
  },
  // Tests must assert something.
  {
    files: ['src/**/*.test.{ts,tsx}'],
    plugins: { vitest },
    rules: { 'vitest/expect-expect': ['warn', { assertFunctionNames: ['expect', 'expect*', '*.expect'] }] },
  },
  // A story's play function must contain an expect.
  {
    files: ['src/**/*.stories.tsx'],
    rules: { 'no-restricted-syntax': ['warn', playWithoutExpect] },
  },
  // Accessibility: jsx-a11y recommended on components (primitives included) and pages.
  {
    files: ['src/pages/**/*.tsx', 'src/components/**/*.tsx'],
    ignores: ['src/**/*.test.tsx', 'src/**/*.stories.tsx'],
    plugins: { 'jsx-a11y': jsxA11y },
    rules: { ...jsxA11y.flatConfigs.recommended.rules, ...a11yDebt },
  },
  // Storybook recommended rules on stories.
  ...storybook.configs['flat/recommended'],
]
