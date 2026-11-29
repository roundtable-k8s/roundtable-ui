import type { Meta, StoryObj } from '@storybook/react'
import { ErrorBoundary } from './ErrorBoundary'

/**
 * Starts tripped with the given error, so the fallback shows without a child
 * actually throwing (a real throw logs to the console, which the story smoke
 * test treats as a failure).
 */
function tripped(error: Error) {
  return class Tripped extends ErrorBoundary {
    state = { hasError: true, error }
  }
}

const meta: Meta<typeof ErrorBoundary> = {
  title: 'Components/ErrorBoundary',
  component: ErrorBoundary,
  tags: ['autodocs'],
}
export default meta

type Story = StoryObj<typeof ErrorBoundary>

/** No error: the children render as usual. */
export const Healthy: Story = {
  render: () => (
    <ErrorBoundary>
      <p className="text-sm text-gray-300">Page content renders normally.</p>
    </ErrorBoundary>
  ),
}

/** A caught error: the default fallback with its message, a link home and Reload. */
export const Tripped: Story = {
  parameters: {
    rules: { skip: ['no-placeholder-text'], reason: 'Shows a real JavaScript error message, which contains the word "undefined".' },
  },
  render: () => {
    const B = tripped(new Error("Cannot read properties of undefined (reading 'status')"))
    return <B><p>never shown</p></B>
  },
}

/** An error with an empty message reads "An unexpected error occurred". */
export const NoMessage: Story = {
  render: () => {
    const B = tripped(new Error(''))
    return <B><p>never shown</p></B>
  },
}

/** A custom fallback replaces the default panel. */
export const CustomFallback: Story = {
  render: () => {
    const B = tripped(new Error('boom'))
    return (
      <B fallback={<p role="alert" className="text-sm text-red-300">This panel failed to load.</p>}>
        <p>never shown</p>
      </B>
    )
  },
}

/** Stress: a very long error message in a narrow container. */
export const LongMessageNarrow: Story = {
  render: () => {
    const B = tripped(new Error('Failed to parse /api/chains response: ' + 'unexpected token in JSON at position 4096 '.repeat(8)))
    return (
      <div className="w-80">
        <B><p>never shown</p></B>
      </div>
    )
  },
}
