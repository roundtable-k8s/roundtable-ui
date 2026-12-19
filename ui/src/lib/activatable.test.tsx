import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { activatable, FOCUS_RING } from './activatable'

function Probe({ onActivate, expanded, nested }: { onActivate: () => void; expanded?: boolean; nested?: boolean }) {
  const target = (
    <div data-testid="target" {...activatable(onActivate, expanded)}>
      <button data-testid="inner" type="button">inner</button>
    </div>
  )
  return nested ? <a href="#outer" data-testid="outer">{target}</a> : target
}

describe('FOCUS_RING', () => {
  it('is a visible focus ring, not an empty class list', () => {
    expect(FOCUS_RING).toContain('focus-visible:ring-2')
    expect(FOCUS_RING).toContain('focus:outline-none')
  })
})

describe('activatable props', () => {
  it('omits aria-expanded when the expanded state is not given', () => {
    expect('aria-expanded' in activatable(() => {})).toBe(false)
  })

  it('sets aria-expanded from the given state, true or false', () => {
    expect(activatable(() => {}, true)['aria-expanded']).toBe(true)
    expect(activatable(() => {}, false)['aria-expanded']).toBe(false)
  })

  it('is a keyboard-reachable button', () => {
    const props = activatable(() => {})
    expect(props.role).toBe('button')
    expect(props.tabIndex).toBe(0)
  })
})

describe('activatable click', () => {
  it('activates on a click on the element itself', () => {
    const onActivate = vi.fn()
    const { getByTestId } = render(<Probe onActivate={onActivate} />)
    fireEvent.click(getByTestId('target'))
    expect(onActivate).toHaveBeenCalledTimes(1)
  })

  it('ignores a click that bubbled up from an inner button', () => {
    const onActivate = vi.fn()
    const { getByTestId } = render(<Probe onActivate={onActivate} />)
    fireEvent.click(getByTestId('inner'))
    expect(onActivate).not.toHaveBeenCalled()
  })

  it('still activates on a click on the element itself when an ancestor is a link', () => {
    const onActivate = vi.fn()
    const { getByTestId } = render(<Probe onActivate={onActivate} nested />)
    fireEvent.click(getByTestId('target'))
    expect(onActivate).toHaveBeenCalledTimes(1)
  })
})

describe('activatable keyboard', () => {
  it('activates on Enter and on Space, and prevents the default action', () => {
    const onActivate = vi.fn()
    const { getByTestId } = render(<Probe onActivate={onActivate} />)
    const enter = fireEvent.keyDown(getByTestId('target'), { key: 'Enter' })
    const space = fireEvent.keyDown(getByTestId('target'), { key: ' ' })
    expect(onActivate).toHaveBeenCalledTimes(2)
    expect(enter).toBe(false)
    expect(space).toBe(false)
  })

  it('ignores other keys', () => {
    const onActivate = vi.fn()
    const { getByTestId } = render(<Probe onActivate={onActivate} />)
    const result = fireEvent.keyDown(getByTestId('target'), { key: 'a' })
    expect(onActivate).not.toHaveBeenCalled()
    expect(result).toBe(true)
  })

  it('ignores key presses that come from an inner control', () => {
    const onActivate = vi.fn()
    const { getByTestId } = render(<Probe onActivate={onActivate} />)
    fireEvent.keyDown(getByTestId('inner'), { key: 'Enter' })
    expect(onActivate).not.toHaveBeenCalled()
  })
})
