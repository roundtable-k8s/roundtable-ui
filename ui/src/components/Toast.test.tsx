import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ToastProvider, useToast } from './Toast'

// Helper component to test the toast hook
function ToastTrigger({ message, type }: { message: string; type: 'success' | 'info' | 'warning' | 'error' }) {
  const { addToast } = useToast()
  return <button onClick={() => addToast(message, type)}>Show Toast</button>
}

describe('Toast', () => {
  it('throws error when useToast is used outside provider', () => {
    // Suppress console.error for this test
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    
    expect(() => {
      render(<ToastTrigger message="test" type="info" />)
    }).toThrow('useToast must be used within ToastProvider')
    
    consoleError.mockRestore()
  })

  it('puts toasts in a live region and names the dismiss button', async () => {
    const user = userEvent.setup()
    render(<ToastProvider><ToastTrigger message="Boom" type="error" /></ToastProvider>)
    await user.click(screen.getByText('Show Toast'))
    const region = screen.getByRole('region', { name: 'Notifications' })
    expect(region).toHaveAttribute('aria-live', 'polite')
    expect(region).toContainElement(screen.getByRole('alert'))
    expect(screen.getByRole('button', { name: 'Dismiss notification' })).toBeInTheDocument()
  })

  // The item's root element is the parent of its message text.
  const itemOf = (text: string) => screen.getByText(text).parentElement as HTMLElement

  it('slides a new toast in from below, then to its resting place once mounted', async () => {
    render(<ToastProvider><ToastTrigger message="Slide" type="info" /></ToastProvider>)
    fireEvent.click(screen.getByText('Show Toast'))
    expect(itemOf('Slide')).toHaveClass('translate-y-4', 'opacity-0')
    expect(itemOf('Slide')).not.toHaveClass('translate-x-full')
    await waitFor(() => expect(itemOf('Slide')).toHaveClass('translate-x-0', 'opacity-100'))
    expect(itemOf('Slide')).not.toHaveClass('translate-y-4')
    // Pointer events are re-enabled on the toast so its dismiss button can be clicked.
    expect(itemOf('Slide')).toHaveClass('pointer-events-auto')
  })

  it.each(['success', 'info', 'warning'] as const)('shows a %s message without an alert role', async (type) => {
    const user = userEvent.setup()
    render(<ToastProvider><ToastTrigger message="Hello" type={type} /></ToastProvider>)
    await user.click(screen.getByText('Show Toast'))
    expect(screen.getByText('Hello')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('announces an error message with role="alert"', async () => {
    const user = userEvent.setup()
    render(<ToastProvider><ToastTrigger message="Error message" type="error" /></ToastProvider>)
    await user.click(screen.getByText('Show Toast'))
    expect(screen.getByRole('alert')).toHaveTextContent('Error message')
  })

  it('shows multiple toasts at the same time', async () => {
    const user = userEvent.setup()
    
    function MultipleToastTriggers() {
      const { addToast } = useToast()
      return (
        <div>
          <button onClick={() => addToast('First toast', 'success')}>Toast 1</button>
          <button onClick={() => addToast('Second toast', 'error')}>Toast 2</button>
        </div>
      )
    }

    render(
      <ToastProvider>
        <MultipleToastTriggers />
      </ToastProvider>
    )

    await user.click(screen.getByText('Toast 1'))
    await user.click(screen.getByText('Toast 2'))

    expect(screen.getByText('First toast')).toBeInTheDocument()
    expect(screen.getByText('Second toast')).toBeInTheDocument()
  })

  describe('with fake timers', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    function Many() {
      const { addToast } = useToast()
      return <button onClick={() => addToast(`Toast ${++n}`, 'info')}>Add</button>
    }
    let n = 0
    beforeEach(() => { n = 0 })

    it('auto-dismisses after 5 seconds, not before', () => {
      render(<ToastProvider><ToastTrigger message="Bye soon" type="info" /></ToastProvider>)
      fireEvent.click(screen.getByText('Show Toast'))
      act(() => { vi.advanceTimersByTime(4900) })
      expect(screen.getByText('Bye soon')).toBeInTheDocument()
      act(() => { vi.advanceTimersByTime(100 + 300) })
      expect(screen.queryByText('Bye soon')).toBeNull()
    })

    it('slides out only the toast whose dismiss button was clicked', () => {
      render(<ToastProvider><Many /></ToastProvider>)
      fireEvent.click(screen.getByText('Add'))
      fireEvent.click(screen.getByText('Add'))
      fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss notification' })[0])
      expect(itemOf('Toast 1')).toHaveClass('translate-x-full', 'opacity-0')
      expect(itemOf('Toast 2')).not.toHaveClass('translate-x-full')
    })

    it('cancels pending toast timers when the provider unmounts', () => {
      const setSpy = vi.spyOn(globalThis, 'setTimeout')
      const clearSpy = vi.spyOn(globalThis, 'clearTimeout')
      const { unmount } = render(<ToastProvider><ToastTrigger message="Pending" type="info" /></ToastProvider>)
      fireEvent.click(screen.getByText('Show Toast'))
      const autoDismissIndex = setSpy.mock.calls.findIndex(([, ms]) => ms === 5000)
      const handle = setSpy.mock.results[autoDismissIndex].value
      unmount()
      // forEach passes (value, key, set), so compare the first argument of each call.
      expect(clearSpy.mock.calls.map(([timer]) => timer)).toContain(handle)
      setSpy.mockRestore()
      clearSpy.mockRestore()
    })

    it('removes a toast when its dismiss button is clicked', () => {
      render(<ToastProvider><ToastTrigger message="Close me" type="success" /></ToastProvider>)
      fireEvent.click(screen.getByText('Show Toast'))
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
      act(() => { vi.advanceTimersByTime(300) })
      expect(screen.queryByText('Close me')).toBeNull()
    })

    it('dismisses only the toast whose button was clicked', () => {
      render(<ToastProvider><Many /></ToastProvider>)
      fireEvent.click(screen.getByText('Add'))
      fireEvent.click(screen.getByText('Add'))
      fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss notification' })[0])
      act(() => { vi.advanceTimersByTime(300) })
      expect(screen.getAllByRole('button', { name: 'Dismiss notification' })).toHaveLength(1)
    })

    it('keeps at most 5 toasts, dropping the oldest', () => {
      render(<ToastProvider><Many /></ToastProvider>)
      for (let i = 0; i < 7; i++) fireEvent.click(screen.getByText('Add'))
      expect(screen.getAllByRole('button', { name: 'Dismiss notification' })).toHaveLength(5)
      expect(screen.queryByText('Toast 1')).toBeNull()
      expect(screen.queryByText('Toast 2')).toBeNull()
      expect(screen.getByText('Toast 3')).toBeInTheDocument()
      expect(screen.getByText('Toast 7')).toBeInTheDocument()
    })
  })
})
