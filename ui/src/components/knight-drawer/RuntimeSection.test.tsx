import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { RuntimeSection } from './RuntimeSection'

const runtime = (activeTasks: number) => ({ model: 'claude-haiku-5-5', uptime: 3720, activeTasks })

// The value cell sits next to its label, so find it from the label the user reads.
const valueOf = (label: string) => screen.getByText(label).nextElementSibling as HTMLElement

describe('RuntimeSection', () => {
  it('shows the model, the formatted uptime and the active task count', () => {
    render(<RuntimeSection runtime={runtime(2)} />)
    expect(screen.getByText('Runtime')).toBeInTheDocument()
    expect(screen.getByText('claude-haiku-5-5')).toBeInTheDocument()
    expect(valueOf('Uptime')).toHaveTextContent('1h 2m')
    expect(valueOf('Active Tasks')).toHaveTextContent('2')
  })

  it('marks zero active tasks as idle', () => {
    render(<RuntimeSection runtime={runtime(0)} />)
    expect(valueOf('Active Tasks')).toHaveTextContent('0')
    expect(valueOf('Active Tasks')).toHaveAttribute('data-tone', 'idle')
  })

  it('marks one or more active tasks as busy', () => {
    render(<RuntimeSection runtime={runtime(3)} />)
    expect(valueOf('Active Tasks')).toHaveTextContent('3')
    expect(valueOf('Active Tasks')).toHaveAttribute('data-tone', 'busy')
  })

  it('treats exactly one active task as busy', () => {
    render(<RuntimeSection runtime={runtime(1)} />)
    expect(valueOf('Active Tasks')).toHaveAttribute('data-tone', 'busy')
  })
})
