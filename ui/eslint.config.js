import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import storybook from 'eslint-plugin-storybook'

// Rules left at 'warn' are tracked debt: existing violations that were more than a few lines to
// fix. Fix them and move the rule back to 'error'; never disable a rule wholesale.
const a11yDebt = {
  'jsx-a11y/click-events-have-key-events': 'warn',
  'jsx-a11y/no-static-element-interactions': 'warn',
  'jsx-a11y/no-autofocus': 'warn',
}

const parser = { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } }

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
  // Pages and components compose from the shared Button (src/components/ui). Raw <button> elements
  // that are not buttons in the design sense (rows, tabs, chips, disclosure headers) carry an inline
  // disable with a reason. Warning only.
  {
    files: ['src/pages/**/*.tsx', 'src/components/**/*.tsx'],
    ignores: ['src/pages/**/*.test.tsx', 'src/components/ui/**', 'src/components/**/*.stories.tsx', 'src/components/**/*.test.tsx'],
    rules: {
      'no-restricted-syntax': ['warn', {
        selector: "JSXOpeningElement[name.name='button']",
        message: 'Use the shared Button from components/ui (or CopyButton/RefreshButton) instead of a raw <button>.',
      }],
    },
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
