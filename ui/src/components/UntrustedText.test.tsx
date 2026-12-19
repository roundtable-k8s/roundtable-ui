import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { UntrustedText } from './UntrustedText'
import { SafeMarkdown } from './SafeMarkdown'
import { sanitizeText, safeUrl } from '../lib/untrusted'

const HOSTILE = '<img src=x onerror=alert(1)> [click](javascript:alert(1))'

describe('UntrustedText', () => {
  it('renders hostile HTML and javascript: links as inert text', () => {
    const { container } = render(<UntrustedText text={HOSTILE} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('a')).toBeNull()
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>')
    expect(container.textContent).toContain('javascript:alert(1)')
  })

  it('strips ANSI and control characters', () => {
    expect(sanitizeText('\u001b[31mred\u001b[0m\u0007 ok​‮\r\nx\u0000')).toBe('red ok​\nx')
  })

  it('collapses long content instead of removing it', () => {
    render(<UntrustedText text={'a'.repeat(50)} collapseAfter={10} />)
    fireEvent.click(screen.getByText(/Show all/))
    expect(screen.getByText('a'.repeat(50))).toBeTruthy()
  })

  it('shows only the first collapseAfter characters, followed by an ellipsis, until expanded', () => {
    const { container } = render(<UntrustedText text={'0123456789ABCDEF'} collapseAfter={10} />)
    expect(container.querySelector('pre')?.textContent).toBe('0123456789…')
    expect(container.textContent).not.toContain('ABCDEF')
    fireEvent.click(screen.getByRole('button', { name: 'Show all (16 chars)' }))
    expect(container.querySelector('pre')?.textContent).toBe('0123456789ABCDEF')
  })

  it('offers a "Show less" button that collapses the content again', () => {
    const { container } = render(<UntrustedText text={'0123456789ABCDEF'} collapseAfter={10} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show all (16 chars)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
    expect(container.querySelector('pre')?.textContent).toBe('0123456789…')
  })

  it('does not collapse content whose length equals collapseAfter', () => {
    const { container } = render(<UntrustedText text={'a'.repeat(10)} collapseAfter={10} />)
    expect(container.querySelector('pre')?.textContent).toBe('a'.repeat(10))
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull()
  })

  it('collapses content one character longer than collapseAfter', () => {
    render(<UntrustedText text={'a'.repeat(11)} collapseAfter={10} />)
    expect(screen.getByRole('button', { name: 'Show all (11 chars)' })).toBeTruthy()
  })
})

describe('SafeMarkdown', () => {
  it('does not render raw HTML or unsafe link schemes', () => {
    const { container } = render(<SafeMarkdown>{`${HOSTILE}\n\n[ok](https://example.com) ![i](http://x/y.png)`}</SafeMarkdown>)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('script')).toBeNull()
    const links = Array.from(container.querySelectorAll('a'))
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://example.com'])
    expect(links[0].getAttribute('rel')).toContain('noopener')
  })

  it('shows an image as its alt text, never as an image', () => {
    const { container } = render(<SafeMarkdown>{'See ![load chart](http://x/y.png) here.'}</SafeMarkdown>)
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toBe('See load chart here.')
  })

  it('shows nothing for an image with no alt text', () => {
    const { container } = render(<SafeMarkdown>{'Before ![](http://x/y.png) after.'}</SafeMarkdown>)
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toBe('Before  after.')
  })

  it('safeUrl allows only http(s) and local paths', () => {
    expect(safeUrl('javascript:alert(1)')).toBe('')
    expect(safeUrl('data:text/html,x')).toBe('')
    expect(safeUrl('//evil.com')).toBe('')
    expect(safeUrl('https://a.b/c')).toBe('https://a.b/c')
    expect(safeUrl('/x')).toBe('/x')
  })
})
