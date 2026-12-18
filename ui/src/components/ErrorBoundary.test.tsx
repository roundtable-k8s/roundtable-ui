import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ErrorBoundary } from './ErrorBoundary'

// Component that throws an error
function ThrowError({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('Test error')
  }
  return <div>Normal content</div>
}

describe('ErrorBoundary', () => {
  it('renders children normally when no error occurs', () => {
    render(
      <ErrorBoundary>
        <div>Test content</div>
      </ErrorBoundary>
    )
    
    expect(screen.getByText('Test content')).toBeInTheDocument()
  })

  it('catches errors and displays error UI', () => {
    // Suppress console.error for this test
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    
    render(
      <ErrorBoundary>
        <ThrowError shouldThrow={true} />
      </ErrorBoundary>
    )
    
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument()
    
    consoleError.mockRestore()
  })

  it('displays error message in error UI', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    
    render(
      <ErrorBoundary>
        <ThrowError shouldThrow={true} />
      </ErrorBoundary>
    )
    
    expect(screen.getByText('Test error')).toBeInTheDocument()
    
    consoleError.mockRestore()
  })

  it('reloads the page when Reload is clicked', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, reload } })
    try {
      render(
        <ErrorBoundary>
          <ThrowError shouldThrow={true} />
        </ErrorBoundary>
      )
      fireEvent.click(screen.getByRole('button', { name: /reload/i }))
      expect(reload).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original })
      consoleError.mockRestore()
    }
  })

  it('provides reload button in error UI', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    
    render(
      <ErrorBoundary>
        <ThrowError shouldThrow={true} />
      </ErrorBoundary>
    )
    
    expect(screen.getByRole('button', { name: /reload/i })).toBeInTheDocument()
    
    consoleError.mockRestore()
  })

  it('announces the error UI as an alert with a link back to the Command Center', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <ErrorBoundary>
        <ThrowError shouldThrow={true} />
      </ErrorBoundary>
    )
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Back to Command Center' }).getAttribute('href')).toBe('/')
    consoleError.mockRestore()
  })

  it('renders children again when resetKeys change after an error', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { rerender } = render(
      <ErrorBoundary resetKeys={['/a']}>
        <ThrowError shouldThrow={true} />
      </ErrorBoundary>
    )
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument()

    rerender(
      <ErrorBoundary resetKeys={['/b']}>
        <ThrowError shouldThrow={false} />
      </ErrorBoundary>
    )
    expect(screen.getByText('Normal content')).toBeInTheDocument()
    expect(screen.queryByText(/Something went wrong/i)).not.toBeInTheDocument()
    consoleError.mockRestore()
  })

  it('stays on the error UI when resetKeys are unchanged', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { rerender } = render(
      <ErrorBoundary resetKeys={['/a']}>
        <ThrowError shouldThrow={true} />
      </ErrorBoundary>
    )
    rerender(
      <ErrorBoundary resetKeys={['/a']}>
        <ThrowError shouldThrow={false} />
      </ErrorBoundary>
    )
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument()
    consoleError.mockRestore()
  })

  it('renders children again when the number of resetKeys shrinks, even if the remaining keys match', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { rerender } = render(
      <ErrorBoundary resetKeys={['/a', '/b']}>
        <ThrowError shouldThrow={true} />
      </ErrorBoundary>
    )
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument()

    rerender(
      <ErrorBoundary resetKeys={['/a']}>
        <ThrowError shouldThrow={false} />
      </ErrorBoundary>
    )
    expect(screen.getByText('Normal content')).toBeInTheDocument()
    consoleError.mockRestore()
  })

  it('logs the caught error with its message to the console', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <ErrorBoundary>
        <ThrowError shouldThrow={true} />
      </ErrorBoundary>
    )
    expect(consoleError).toHaveBeenCalledWith(
      'ErrorBoundary caught:',
      expect.objectContaining({ message: 'Test error' }),
      expect.anything(),
    )
    consoleError.mockRestore()
  })

  it('shows the generic message when the error state holds no error object', () => {
    // React itself fails on a thrown null in dev, so drive render() with the state directly.
    const boundary = new ErrorBoundary({ children: null })
    boundary.state = { hasError: true, error: null }
    render(<>{boundary.render()}</>)
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument()
    expect(screen.getByText('An unexpected error occurred')).toBeInTheDocument()
  })

  it('leaves the error UI and renders children again after Reload is clicked', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, reload } })
    let broken = true
    function Recoverable() {
      if (broken) throw new Error('Test error')
      return <div>Recovered content</div>
    }
    try {
      render(
        <ErrorBoundary>
          <Recoverable />
        </ErrorBoundary>
      )
      expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument()
      broken = false
      fireEvent.click(screen.getByRole('button', { name: /reload/i }))
      expect(reload).toHaveBeenCalledTimes(1)
      expect(screen.getByText('Recovered content')).toBeInTheDocument()
      expect(screen.queryByText(/Something went wrong/i)).not.toBeInTheDocument()
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original })
      consoleError.mockRestore()
    }
  })

  it('handles multiple children', () => {
    render(
      <ErrorBoundary>
        <div>First child</div>
        <div>Second child</div>
      </ErrorBoundary>
    )
    
    expect(screen.getByText('First child')).toBeInTheDocument()
    expect(screen.getByText('Second child')).toBeInTheDocument()
  })
})
