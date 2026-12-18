import { describe, it, expect } from 'vitest'
import type { SessionEntry } from '../hooks/useKnightSession'
import { entryIcon, entryTone, entryLabel, entryTokens } from './sessionEntries'

const e = (p: Partial<SessionEntry>) => ({ id: '1', type: 'message', timestamp: '', ...p }) as SessionEntry

const NEUTRAL = { card: 'border-gray-500/30 bg-gray-500/5', badge: 'bg-gray-500/20 text-gray-400' }

describe('sessionEntries', () => {
  it('maps icons incl. thinking, compaction and message roles', () => {
    expect(entryIcon(e({ type: 'thinking' }))).toBe('🧠')
    expect(entryIcon(e({ type: 'compaction' }))).toBe('📦')
    expect(entryIcon(e({ role: 'user' }))).toBe('📨')
    expect(entryIcon(e({ role: 'assistant' }))).toBe('🤖')
    expect(entryIcon(e({ role: 'system' }))).toBe('💬')
    expect(entryIcon(e({ type: 'weird' }))).toBe('●')
  })
  it('shows the exact icon for each non-message entry type', () => {
    expect(entryIcon(e({ type: 'user' }))).toBe('📨')
    expect(entryIcon(e({ type: 'assistant' }))).toBe('🤖')
    expect(entryIcon(e({ type: 'tool_use' }))).toBe('🔧')
    expect(entryIcon(e({ type: 'tool_result' }))).toBe('📋')
  })
  it('resolves tones from type or role', () => {
    expect(entryTone(e({ role: 'user' })).card).toContain('blue')
    expect(entryTone(e({ type: 'tool_use' })).badge).toContain('purple')
    expect(entryTone(e({ type: 'nope' })).card).toContain('gray')
  })
  it('returns the exact tone for every role and type', () => {
    expect(entryTone(e({ role: 'user' }))).toEqual({ card: 'border-blue-500/30 bg-blue-500/5', badge: 'bg-blue-500/20 text-blue-300' })
    expect(entryTone(e({ role: 'assistant' }))).toEqual({ card: 'border-green-500/30 bg-green-500/5', badge: 'bg-green-500/20 text-green-400' })
    expect(entryTone(e({ role: 'system' }))).toEqual(NEUTRAL)
    expect(entryTone(e({ role: undefined }))).toEqual(NEUTRAL)
    expect(entryTone(e({ type: 'user' }))).toEqual({ card: 'border-blue-500/30 bg-blue-500/5', badge: 'bg-blue-500/20 text-blue-300' })
    expect(entryTone(e({ type: 'assistant' }))).toEqual({ card: 'border-green-500/30 bg-green-500/5', badge: 'bg-green-500/20 text-green-400' })
    expect(entryTone(e({ type: 'tool_use' }))).toEqual({ card: 'border-purple-500/30 bg-purple-500/5', badge: 'bg-purple-500/20 text-purple-300' })
    expect(entryTone(e({ type: 'tool_result' }))).toEqual({ card: 'border-amber-500/30 bg-amber-500/5', badge: 'bg-amber-500/20 text-amber-400' })
    expect(entryTone(e({ type: 'thinking' }))).toEqual(NEUTRAL)
    expect(entryTone(e({ type: 'compaction' }))).toEqual({ card: 'border-red-500/30 bg-red-500/5', badge: 'bg-red-500/20 text-red-300' })
    expect(entryTone(e({ type: 'nope' }))).toEqual(NEUTRAL)
  })
  it('labels without collapsing to "message"', () => {
    expect(entryLabel(e({ role: 'assistant', text: '' }))).toEqual({ text: 'assistant message', placeholder: true })
    expect(entryLabel(e({ type: 'tool_use', toolName: 'bash' }))).toEqual({ text: 'bash', placeholder: false })
  })
  it('uses trimmed text as a real (non-placeholder) label', () => {
    expect(entryLabel(e({ role: 'user', text: '  hello  ' }))).toEqual({ text: 'hello', placeholder: false })
    expect(entryLabel(e({ type: 'thinking', text: '  considering  ' }))).toEqual({ text: 'considering', placeholder: false })
  })
  it('treats whitespace-only text as empty and falls through to the next label', () => {
    expect(entryLabel(e({ type: 'thinking', text: '   ' }))).toEqual({ text: 'thinking', placeholder: true })
    expect(entryLabel(e({ role: 'user', text: ' \n ' }))).toEqual({ text: 'user message', placeholder: true })
  })
  it('falls back to the role for message entries, and only for message entries', () => {
    expect(entryLabel(e({ type: 'message', role: 'user' }))).toEqual({ text: 'user message', placeholder: true })
    expect(entryLabel(e({ type: 'thinking', role: 'user' }))).toEqual({ text: 'thinking', placeholder: true })
  })
  it('uses the tool name when there is no text, and never invents one', () => {
    expect(entryLabel(e({ type: 'thinking', toolName: 'read' }))).toEqual({ text: 'read', placeholder: false })
    expect(entryLabel(e({ type: 'thinking' }))).toEqual({ text: 'thinking', placeholder: true })
    expect(entryLabel(e({ type: 'message' }))).toEqual({ text: 'message', placeholder: true })
  })
  it('sums tokens', () => {
    expect(entryTokens(e({ tokens: { input: 2, output: 3 } as SessionEntry['tokens'] }))).toBe(5)
    expect(entryTokens(e({}))).toBe(0)
  })
})
