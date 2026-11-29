import type { Preview } from '@storybook/react'
import { MemoryRouter } from 'react-router-dom'
import { noNetwork } from '../src/test/storyFetch'
import '../src/index.css'

const preview: Preview = {
  decorators: [
    noNetwork,
    (Story) => (
      <MemoryRouter>
        <Story />
      </MemoryRouter>
    ),
  ],
  parameters: {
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
