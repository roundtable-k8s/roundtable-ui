import tseslint from 'typescript-eslint'

// Pages compose from the shared Button (src/components/ui). Raw <button> elements that are not
// buttons in the design sense (rows, tabs, chips, disclosure headers) carry an inline disable with a reason.
export default [
  { ignores: ['dist/**', 'storybook-static/**'] },
  {
    files: ['src/pages/**/*.tsx'],
    ignores: ['src/pages/**/*.test.tsx'],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: {
      'no-restricted-syntax': ['warn', {
        selector: "JSXOpeningElement[name.name='button']",
        message: 'Use the shared Button from components/ui (or CopyButton/RefreshButton) instead of a raw <button>.',
      }],
    },
  },
]
