import { describe, it, expect, vi, afterEach } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Inbox } from 'lucide-react'
import {
  Spinner, EmptyState, ListState, PageHeader, RefreshButton, StatCard, Badge, ProgressBar,
  Modal, Drawer, CopyButton,
} from './index'
import { buttonClass } from './Button'

afterEach(() => vi.restoreAllMocks())

describe('Spinner', () => {
  it('is a labelled status of the medium size by default', () => {
    render(<Spinner />)
    const s = screen.getByRole('status', { name: 'Loading' })
    expect(s).toHaveClass('animate-spin', 'w-8', 'h-8')
    expect(s).not.toHaveAttribute('aria-hidden')
  })
  it('has the small size', () => {
    render(<Spinner size="sm" />)
    expect(screen.getByRole('status')).toHaveClass('w-5', 'h-5')
    expect(screen.getByRole('status')).not.toHaveClass('w-8')
  })
  it('is hidden from assistive tech when decorative', () => {
    const { container } = render(<Spinner decorative />)
    const el = container.firstElementChild as HTMLElement
    expect(el).toHaveAttribute('aria-hidden', 'true')
    expect(el).not.toHaveAttribute('role')
    expect(screen.queryByRole('status')).toBeNull()
    expect(el).toHaveClass('animate-spin')
  })
})

describe('EmptyState', () => {
  it('renders the icon and sub text when given', () => {
    const { container } = render(<EmptyState icon={Inbox} title="Nothing" sub="Try later" />)
    expect(container.querySelector('svg')).not.toBeNull()
    expect(screen.getByText('Try later')).toBeInTheDocument()
  })
  it('renders only the title without an icon or sub', () => {
    const { container } = render(<EmptyState title="Nothing" />)
    expect(container.querySelector('svg')).toBeNull()
    expect(container.querySelectorAll('p')).toHaveLength(1)
    expect(container.textContent).toBe('Nothing')
  })
  it('can render the title as a heading', () => {
    render(<EmptyState title="Nothing" titleAs="h1" />)
    expect(screen.getByRole('heading', { level: 1, name: 'Nothing' })).toBeInTheDocument()
  })
})

describe('ListState edge cases', () => {
  const base = { what: 'missions', emptyTitle: 'None', emptySub: 'Create one.' }
  it('offers no Retry without an onRetry handler', () => {
    render(<ListState {...base} loading={false} error="boom" count={0} />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })
  it('offers no Retry when there is already data', () => {
    render(<ListState {...base} loading={false} error="boom" count={3} onRetry={() => {}}><p>rows</p></ListState>)
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    expect(screen.getByText('rows')).toBeInTheDocument()
  })
  it('hides the children behind a first-fetch error', () => {
    render(<ListState {...base} loading={false} error="boom" count={0}><p>rows</p></ListState>)
    expect(screen.queryByText('rows')).toBeNull()
  })
  it('keeps showing existing rows while refreshing', () => {
    render(<ListState {...base} loading error={null} count={2}><p>rows</p></ListState>)
    expect(screen.getByText('rows')).toBeInTheDocument()
    expect(screen.queryByRole('status')).toBeNull()
  })
  it('shows the empty state, not a spinner, when idle with no rows', () => {
    render(<ListState {...base} loading={false} error={null} count={0} icon={Inbox} />)
    expect(screen.getByTestId('list-empty')).toBeInTheDocument()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByTestId('list-empty').querySelector('svg')).not.toBeNull()
  })
})

describe('PageHeader', () => {
  it('renders subtitle and actions when given', () => {
    render(<PageHeader icon={Inbox} title="T" subtitle="sub"><button>act</button></PageHeader>)
    expect(screen.getByRole('heading', { level: 1, name: 'T' })).toBeInTheDocument()
    expect(screen.getByText('sub')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'act' })).toBeInTheDocument()
  })
  it('renders neither without them', () => {
    const { container } = render(<PageHeader icon={Inbox} title="T" />)
    expect(container.querySelector('p')).toBeNull()
    expect(container.firstElementChild!.children).toHaveLength(1)
  })
})

describe('RefreshButton', () => {
  it('does not spin by default and spins while loading', () => {
    const { container, rerender } = render(<RefreshButton onClick={() => {}} />)
    const icon = () => container.querySelector('svg')!
    expect(icon()).toHaveClass('w-4', 'h-4')
    expect(icon()).not.toHaveClass('animate-spin')
    expect(icon().getAttribute('class')).not.toMatch(/Stryker/)
    expect(icon().getAttribute('class')!.trim()).toBe(icon().getAttribute('class')!.replace(/\s+/g, ' ').trim())
    rerender(<RefreshButton onClick={() => {}} loading />)
    expect(icon()).toHaveClass('animate-spin', 'w-4', 'h-4')
  })
  it('is enabled by default', () => {
    render(<RefreshButton onClick={() => {}} />)
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
  })
})

describe('StatCard', () => {
  it('defaults the value colour to white', () => {
    render(<StatCard label="L" value={5} />)
    expect(screen.getByText('5')).toHaveClass('text-white')
  })
  it('uses the given colour for value and icon', () => {
    render(<StatCard label="L" value={5} color="text-red-400" icon={<i data-testid="ic" />} />)
    expect(screen.getByText('5')).toHaveClass('text-red-400')
    expect(screen.getByTestId('ic').parentElement).toHaveClass('text-red-400')
  })
  it('renders total and detail only when given', () => {
    const { container, rerender } = render(<StatCard label="L" value={5} />)
    expect(container.textContent).toBe('L5')
    rerender(<StatCard label="L" value={5} total={0} detail="why" />)
    expect(container.textContent).toBe('L5/0why')
  })
})

describe('Badge', () => {
  it('uses the compact size by default and the larger one for sm', () => {
    const { rerender } = render(<Badge tone="gray" testId="b">x</Badge>)
    expect(screen.getByTestId('b')).toHaveClass('px-2', 'py-0.5', 'text-xs')
    rerender(<Badge tone="gray" testId="b" size="sm">x</Badge>)
    expect(screen.getByTestId('b')).toHaveClass('px-2.5', 'py-1', 'text-sm')
    expect(screen.getByTestId('b')).not.toHaveClass('text-xs')
  })
  it('lays out an icon inline, and omits the layout without one', () => {
    const { rerender } = render(<Badge tone="gray" testId="b">x</Badge>)
    expect(screen.getByTestId('b').className.startsWith('rounded-full border ')).toBe(true)
    rerender(<Badge tone="gray" testId="b" icon={<i data-testid="i" />}>x</Badge>)
    expect(screen.getByTestId('b').className.startsWith('inline-flex items-center gap-1 rounded-full border ')).toBe(true)
    expect(screen.getByTestId('i')).toBeInTheDocument()
  })
  it('appends className after the tone classes, without trailing space when absent', () => {
    const { rerender } = render(<Badge tone="gray" testId="b">x</Badge>)
    expect(screen.getByTestId('b').className.endsWith(' ')).toBe(false)
    expect(screen.getByTestId('b').className).not.toMatch(/Stryker/)
    rerender(<Badge tone="gray" testId="b" className="font-mono">x</Badge>)
    expect(screen.getByTestId('b').className.endsWith(' font-mono')).toBe(true)
  })
  it('uses the tone strength', () => {
    render(<Badge tone="green" strength="strong" testId="b">x</Badge>)
    expect(screen.getByTestId('b')).toHaveClass('bg-green-500/20')
  })
})

describe('ProgressBar', () => {
  it('defaults to a gold fill, h-2 track and clamps the width', () => {
    const { container, rerender } = render(<ProgressBar percent={50} />)
    const track = container.firstElementChild as HTMLElement
    const fill = track.firstElementChild as HTMLElement
    expect(track).toHaveClass('h-2', 'rounded-full', 'overflow-hidden')
    expect(fill).toHaveClass('h-2', 'bg-roundtable-gold/40')
    expect(fill.style.width).toBe('50%')
    rerender(<ProgressBar percent={150} />)
    expect((container.firstElementChild!.firstElementChild as HTMLElement).style.width).toBe('100%')
    rerender(<ProgressBar percent={-5} />)
    expect((container.firstElementChild!.firstElementChild as HTMLElement).style.width).toBe('0%')
  })
  it('takes custom fill and height classes', () => {
    const { container } = render(<ProgressBar percent={10} fillClass="bg-red-500" heightClass="h-4" />)
    const track = container.firstElementChild as HTMLElement
    expect(track).toHaveClass('h-4')
    expect(track.firstElementChild).toHaveClass('h-4', 'bg-red-500')
    expect(track.firstElementChild).not.toHaveClass('bg-roundtable-gold/40')
  })
})

describe('dialog behaviour', () => {
  it('Drawer defaults to a max-w-xl panel and Modal/Drawer are programmatically focusable', () => {
    render(<Drawer label="D" onClose={() => {}}><p>x</p></Drawer>)
    const d = screen.getByRole('dialog')
    expect(d).toHaveClass('w-full', 'max-w-xl')
    expect(d).toHaveAttribute('tabindex', '-1')
  })
  it('Modal dialog is programmatically focusable', () => {
    render(<Modal title="t" onClose={() => {}}>x</Modal>)
    expect(screen.getByRole('dialog')).toHaveAttribute('tabindex', '-1')
  })
  it('Drawer honours a custom width class', () => {
    render(<Drawer label="D" widthClass="w-96" onClose={() => {}}><p>x</p></Drawer>)
    expect(screen.getByRole('dialog')).toHaveClass('w-96')
    expect(screen.getByRole('dialog')).not.toHaveClass('max-w-xl')
  })

  it('focuses the dialog itself when nothing inside is focusable', () => {
    render(<Drawer label="D" onClose={() => {}}><p>text</p></Drawer>)
    expect(screen.getByRole('dialog')).toHaveFocus()
  })
  it('focuses the first focusable element on open', () => {
    render(<Drawer label="D" onClose={() => {}}><button>one</button><button>two</button></Drawer>)
    expect(screen.getByRole('button', { name: 'one' })).toHaveFocus()
  })
  it('does not steal focus from an element already focused inside', () => {
    render(<Modal title="t" onClose={() => {}}><input aria-label="name" autoFocus /></Modal>)
    expect(screen.getByLabelText('name')).toHaveFocus()
  })

  it('Escape closes and does not propagate to outer listeners; other keys do nothing', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const outer = vi.fn()
    window.addEventListener('keydown', outer)
    render(<Modal title="t" onClose={onClose}><button>a</button></Modal>)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(outer).not.toHaveBeenCalled()
    await user.keyboard('a')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(outer).toHaveBeenCalledTimes(1)
    window.removeEventListener('keydown', outer)
  })

  it('does not propagate or close on Escape when closeOnEscape is false... and lets it through', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const outer = vi.fn()
    window.addEventListener('keydown', outer)
    render(<Modal title="t" closeOnEscape={false} onClose={onClose}>x</Modal>)
    await user.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()
    expect(outer).toHaveBeenCalledTimes(1)
    window.removeEventListener('keydown', outer)
  })

  describe('Tab trapping', () => {
    function setup() {
      render(
        <>
          <button>outside</button>
          <Modal title="t" onClose={() => {}}><button>a</button><button>b</button></Modal>
        </>,
      )
      return {
        close: screen.getByRole('button', { name: 'Close' }),
        a: screen.getByRole('button', { name: 'a' }),
        b: screen.getByRole('button', { name: 'b' }),
        outside: screen.getByRole('button', { name: 'outside' }),
        dialog: screen.getByRole('dialog'),
      }
    }
    it('wraps Tab from the last element to the first', async () => {
      const { b, close } = setup()
      b.focus()
      await userEvent.tab()
      expect(close).toHaveFocus()
    })
    it('wraps Shift+Tab from the first element to the last', async () => {
      const { b, close } = setup()
      close.focus()
      await userEvent.tab({ shift: true })
      expect(b).toHaveFocus()
    })
    it('wraps Shift+Tab from the dialog container to the last element', async () => {
      const { b, dialog } = setup()
      dialog.focus()
      await userEvent.tab({ shift: true })
      expect(b).toHaveFocus()
    })
    it('moves normally between inner elements', async () => {
      const { a, b } = setup()
      a.focus()
      await userEvent.tab()
      expect(b).toHaveFocus()
      await userEvent.tab({ shift: true })
      expect(a).toHaveFocus()
    })
    it('pulls focus back in from outside on Tab and Shift+Tab', async () => {
      const { outside, close } = setup()
      outside.focus()
      await userEvent.tab()
      expect(close).toHaveFocus()
      outside.focus()
      await userEvent.tab({ shift: true })
      expect(close).toHaveFocus()
    })
    it('ignores keys other than Tab', async () => {
      const { b } = setup()
      b.focus()
      const ev = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true })
      b.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(false)
      expect(b).toHaveFocus()
    })
    it('keeps focus on the dialog and blocks Tab when nothing is focusable', () => {
      render(<Drawer label="D" onClose={() => {}}><p>text</p></Drawer>)
      const d = screen.getByRole('dialog')
      const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
      d.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(true)
      expect(d).toHaveFocus()
    })
  })

  it('removes its keydown listener on close', () => {
    const add = vi.spyOn(document, 'addEventListener')
    const remove = vi.spyOn(document, 'removeEventListener')
    const { unmount } = render(<Modal title="t" onClose={() => {}}>x</Modal>)
    const added = add.mock.calls.filter(c => c[0] === 'keydown')
    expect(added).toHaveLength(1)
    unmount()
    expect(remove.mock.calls.filter(c => c[0] === 'keydown' && c[1] === added[0][1])).toHaveLength(1)
  })

  it('hands keyboard control back to the outer dialog once the inner one closes', async () => {
    const user = userEvent.setup()
    const outerClose = vi.fn()
    function Stack() {
      const [inner, setInner] = useState(true)
      return (
        <>
          <Modal title="outer" onClose={outerClose}><button>o</button></Modal>
          {inner && <Modal title="inner" onClose={() => setInner(false)}><button>i</button></Modal>}
        </>
      )
    }
    render(<Stack />)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'inner' })).toBeNull()
    expect(outerClose).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    expect(outerClose).toHaveBeenCalledTimes(1)
  })

  it('does not refocus an opener that has left the page', async () => {
    const user = userEvent.setup()
    function H() {
      const [open, setOpen] = useState(false)
      const [showOpener, setShowOpener] = useState(true)
      return (
        <>
          {showOpener && <button onClick={() => setOpen(true)}>opener</button>}
          <button onClick={() => setShowOpener(false)}>hide opener</button>
          {open && <Modal title="t" onClose={() => setOpen(false)}><button onClick={() => setShowOpener(false)}>drop</button></Modal>}
        </>
      )
    }
    render(<H />)
    const opener = screen.getByText('opener')
    await user.click(opener)
    const openerFocus = vi.spyOn(opener, 'focus')
    await user.click(screen.getByText('drop'))
    expect(screen.queryByText('opener')).toBeNull()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(openerFocus).not.toHaveBeenCalled()
  })
})

describe('CopyButton', () => {
  function mockClipboard(ok: boolean) {
    const writeText = vi.fn(() => (ok ? Promise.resolve() : Promise.reject(new Error('denied'))))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    return writeText
  }
  it('uses the shared gray button look and a w-4 h-4 icon by default', () => {
    const { container } = render(<CopyButton text="x" />)
    expect(screen.getByRole('button')).toHaveClass(...buttonClass('gray', 'md').split(' '))
    expect(screen.getByRole('button').className).toBe(buttonClass('gray', 'md'))
    expect(container.querySelector('svg')).toHaveClass('w-4', 'h-4')
  })
  it('replaces the look with className', () => {
    render(<CopyButton text="x" className="mine" />)
    expect(screen.getByRole('button').className).toBe('mine')
  })
  it('copies, flashes the copied label and does not call onError', async () => {
    const writeText = mockClipboard(true)
    const onError = vi.fn()
    render(<CopyButton text="hello" onError={onError} />)
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(screen.getByText('Copied')).toBeInTheDocument())
    expect(writeText).toHaveBeenCalledWith('hello')
    expect(onError).not.toHaveBeenCalled()
  })
  it('reports a denied write through onError', async () => {
    mockClipboard(false)
    const onError = vi.fn()
    render(<CopyButton text="hello" onError={onError} />)
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(onError).toHaveBeenCalledWith(expect.stringContaining('Copy failed')))
    expect(screen.queryByText(/Copy failed/)).toBeNull()
  })
  it('shows the error itself without onError', async () => {
    mockClipboard(false)
    render(<CopyButton text="hello" />)
    fireEvent.click(screen.getByRole('button'))
    expect(await screen.findByText(/Copy failed/)).toBeInTheDocument()
  })
  it('icon-only keeps an accessible name and an empty live region until copied', async () => {
    mockClipboard(true)
    const { container } = render(<CopyButton text="x" iconOnly label="Copy id" iconClassName="w-3 h-3" />)
    expect(screen.getByRole('button', { name: 'Copy id' })).toBeInTheDocument()
    const live = container.querySelector('.sr-only')!
    expect(live.textContent).toBe('')
    expect(container.querySelector('svg')).toHaveClass('w-3', 'h-3')
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(live.textContent).toBe('Copied'))
  })
})
