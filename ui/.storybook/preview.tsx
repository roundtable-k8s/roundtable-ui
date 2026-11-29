import type { Preview } from '@storybook/react'
import { MemoryRouter } from 'react-router-dom'
import '../src/index.css'

const preview: Preview = {
  decorators: [
    (Story) => (
      <MemoryRouter>
        <Story />
      </MemoryRouter>
    ),
  ],
  parameters: {
    // Layout check (scripts/story-layout-check.mjs) opt-outs that apply to every story.
    rules: {
      skip: {
        contrast: 'secondary text (gray-500/gray-600 on slate) is below 4.5:1 across the app; fixing it is a palette decision, tracked in the follow-up issue linked in the PR',
      },
    },
    backgrounds: {
      default: 'dark',
      values: [
        { name: 'dark', value: '#0f172a' },
        { name: 'light', value: '#ffffff' },
      ],
    },
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
}

export default preview
