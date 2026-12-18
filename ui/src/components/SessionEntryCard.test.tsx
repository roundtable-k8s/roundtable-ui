import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SessionEntryCard } from './SessionEntryCard'
import type { SessionEntry } from '../hooks/useKnightSession'

const base: SessionEntry = { id: 'e1', parentId: null, type: 'message', timestamp: '2026-11-20T10:00:00Z' }
const tool: SessionEntry = { ...base, type: 'tool', toolName: 'Bash', input: 'go test ./...', output: 'ok pkg' }

describe('SessionEntryCard page density', () => {
  it('expands and collapses input and output on click', async () => {
    render(<SessionEntryCard entry={tool} density="page" />)
    expect(screen.queryByText('go test ./...')).toBeNull()
    const card = screen.getByRole('button')
    expect(card).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(card)
    expect(card).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Input')).toBeInTheDocument()
    expect(screen.getByText('go test ./...')).toBeInTheDocument()
    expect(screen.getByText('Output')).toBeInTheDocument()
    expect(screen.getByText('ok pkg')).toBeInTheDocument()
    await userEvent.click(card)
    expect(screen.queryByText('go test ./...')).toBeNull()
  })

  it('shows the full text only once expanded, when there is no input or output', async () => {
    render(<SessionEntryCard entry={{ ...base, role: 'assistant', text: 'hello there' }} density="page" />)
    expect(screen.getAllByText('hello there')).toHaveLength(1)
    await userEvent.click(screen.getByRole('button'))
    expect(screen.getAllByText('hello there')).toHaveLength(2)
  })

  it('labels an entry without text by its role as a muted placeholder', () => {
    render(<SessionEntryCard entry={{ ...base, role: 'assistant' }} density="page" />)
    expect(screen.getByText('assistant message')).toHaveClass('italic')
  })

  it('does not mark real text as a placeholder', () => {
    render(<SessionEntryCard entry={{ ...base, text: 'real' }} density="page" />)
    expect(screen.getByText('real')).not.toHaveClass('italic')
  })

  it('shows cost and total tokens, and neither when absent or zero', () => {
    const { rerender } = render(<SessionEntryCard entry={{ ...base, text: 'x', cost: 0.0123, tokens: { input: 1200, output: 340 } }} density="page" />)
    expect(screen.getByText('$0.01')).toBeInTheDocument()
    expect(screen.getByText('1540t')).toBeInTheDocument()
    rerender(<SessionEntryCard entry={{ ...base, text: 'x', cost: 0 }} density="page" />)
    expect(screen.queryByText(/\$/)).toBeNull()
    expect(screen.queryByText(/\dt$/)).toBeNull()
  })

  it('shows the tool name with its title, and no tool label without one', () => {
    const { unmount } = render(<SessionEntryCard entry={tool} density="page" />)
    const name = screen.getByTitle('Bash')
    expect(name).toHaveTextContent('Bash')
    unmount()
    const { container } = render(<SessionEntryCard entry={{ ...base, text: 'x' }} density="page" />)
    expect(container.querySelector('.text-purple-400')).toBeNull()
  })

  it('does not repeat the text when input is present, even if text is set', async () => {
    render(<SessionEntryCard entry={{ ...base, text: 'hello', input: 'in' }} density="page" />)
    await userEvent.click(screen.getByRole('button'))
    expect(screen.getByText('in')).toBeInTheDocument()
    expect(screen.getAllByText('hello')).toHaveLength(1)
  })

  it('renders no extra block when expanded with input and output but no text', async () => {
    const { container } = render(<SessionEntryCard entry={tool} density="page" />)
    await userEvent.click(screen.getByRole('button'))
    expect(container.querySelectorAll('pre')).toHaveLength(2)
  })
})

describe('SessionEntryCard compact density', () => {
  it('shows the entry type and unclamps the text when expanded', async () => {
    render(<SessionEntryCard entry={{ ...base, type: 'tool', toolName: 'Bash', text: 'long text', input: 'in', output: 'out' }} density="compact" />)
    expect(screen.getByText(/tool/)).toBeInTheDocument()
    const text = screen.getByText('long text')
    const input = screen.getByText('→ in')
    const output = screen.getByText('← out')
    for (const p of [text, input, output]) expect(p.className).toMatch(/line-clamp/)
    const card = screen.getByRole('button')
    expect(card).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(card)
    expect(card).toHaveAttribute('aria-expanded', 'true')
    for (const p of [text, input, output]) {
      expect(p.className).not.toMatch(/line-clamp/)
      expect(p.className).toContain('whitespace-pre-wrap')
    }
    await userEvent.click(card)
    expect(text.className).toMatch(/line-clamp/)
  })

  it('shows cost with the token total, and nothing for a zero cost', () => {
    const { rerender } = render(<SessionEntryCard entry={{ ...base, text: 'x', cost: 0.5, tokens: { input: 10, output: 5 } }} density="compact" />)
    expect(screen.getByText('$0.50')).toBeInTheDocument()
    expect(screen.getByText('15 tokens')).toBeInTheDocument()
    rerender(<SessionEntryCard entry={{ ...base, text: 'x', cost: 0, tokens: { input: 10, output: 5 } }} density="compact" />)
    expect(screen.queryByText(/\$/)).toBeNull()
    expect(screen.queryByText(/tokens/)).toBeNull()
  })

  it('shows the entry icon and type with a space between them', () => {
    render(<SessionEntryCard entry={{ ...base, type: 'tool_use', toolName: 'Bash', text: 'x' }} density="compact" />)
    expect(screen.getByText('🔧 tool_use')).toBeInTheDocument()
  })

  it('shows the tool name with its title, and no tool label without one', () => {
    const { unmount } = render(<SessionEntryCard entry={tool} density="compact" />)
    expect(screen.getByTitle('Bash')).toHaveTextContent('Bash')
    unmount()
    const { container } = render(<SessionEntryCard entry={{ ...base, text: 'x' }} density="compact" />)
    expect(container.querySelector('.text-purple-400')).toBeNull()
  })

})
