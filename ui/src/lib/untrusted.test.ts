import { describe, it, expect } from 'vitest'
import { safeUrl, sanitizeText } from './untrusted'

const ESC = '\u001b'
const BEL = '\u0007'

describe('sanitizeText', () => {
  it('returns an empty string for null and undefined', () => {
    expect(sanitizeText(null)).toBe('')
    expect(sanitizeText(undefined)).toBe('')
  })

  it('stringifies non-string input', () => {
    expect(sanitizeText(42)).toBe('42')
    expect(sanitizeText(false)).toBe('false')
    expect(sanitizeText({ toString: () => 'obj' })).toBe('obj')
  })

  it('strips CSI sequences with parameters, private markers and intermediate bytes', () => {
    expect(sanitizeText(`${ESC}[31mred${ESC}[0m`)).toBe('red')
    expect(sanitizeText(`${ESC}[1;31;4mbold`)).toBe('bold')
    expect(sanitizeText(`a${ESC}[?25lb`)).toBe('ab')
    expect(sanitizeText(`a${ESC}[2 qb`)).toBe('ab')
    expect(sanitizeText(`a${ESC}[2/qb`)).toBe('ab')
    expect(sanitizeText(`a${ESC}[mb`)).toBe('ab')
  })

  it('strips every sequence in a string, not only the first', () => {
    expect(sanitizeText(`${ESC}[31mA${ESC}[0mB${ESC}[32mC`)).toBe('ABC')
  })

  it('strips OSC sequences terminated by BEL or by ST', () => {
    expect(sanitizeText(`x${ESC}]0;title${BEL}y`)).toBe('xy')
    expect(sanitizeText(`x${ESC}]8;;https://a.test${ESC}\\link`)).toBe('xlink')
  })

  it('strips an unterminated OSC up to the next escape', () => {
    expect(sanitizeText(`x${ESC}]0;title`)).toBe('x')
  })

  it('strips an OSC with an empty body', () => {
    expect(sanitizeText(`a${ESC}]${BEL}b`)).toBe('ab')
  })

  it('strips two-character escape sequences', () => {
    expect(sanitizeText(`a${ESC}Mb`)).toBe('ab')
    expect(sanitizeText(`a${ESC}Zb`)).toBe('ab')
    expect(sanitizeText(`a${ESC}_b`)).toBe('ab')
    expect(sanitizeText(`a${ESC}^b`)).toBe('ab')
  })

  it('folds CR and CRLF into LF and keeps tabs and newlines', () => {
    expect(sanitizeText('a\rb')).toBe('a\nb')
    expect(sanitizeText('a\r\nb')).toBe('a\nb')
    expect(sanitizeText('a\tb\nc')).toBe('a\tb\nc')
  })

  it('removes C0 and C1 control characters and bidi overrides', () => {
    expect(sanitizeText('a\u0000b\u0007c\u007fd\u009fe')).toBe('abcde')
    expect(sanitizeText('ab‮cd⁦e')).toBe('abcde')
  })
})

describe('safeUrl', () => {
  it('returns an empty string for missing or empty input', () => {
    expect(safeUrl(undefined)).toBe('')
    expect(safeUrl('')).toBe('')
  })

  it('keeps absolute http and https URLs unchanged', () => {
    expect(safeUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1')
    expect(safeUrl('http://example.com')).toBe('http://example.com')
  })

  it('trims surrounding whitespace from a kept URL', () => {
    expect(safeUrl('  https://example.com  ')).toBe('https://example.com')
    expect(safeUrl('\thttp://example.com\n')).toBe('http://example.com')
  })

  it('keeps in-page anchors and relative paths', () => {
    expect(safeUrl('#top')).toBe('#top')
    expect(safeUrl('  #top  ')).toBe('#top')
    expect(safeUrl('/knights/alpha')).toBe('/knights/alpha')
  })

  it('rejects protocol-relative URLs and dangerous schemes', () => {
    expect(safeUrl('//evil.test/x')).toBe('')
    expect(safeUrl('javascript:alert(1)')).toBe('')
    expect(safeUrl('data:text/html,hi')).toBe('')
    expect(safeUrl('ftp://example.com')).toBe('')
  })

  it('rejects strings that are not URLs', () => {
    expect(safeUrl('not a url')).toBe('')
    expect(safeUrl('example.com')).toBe('')
  })
})
