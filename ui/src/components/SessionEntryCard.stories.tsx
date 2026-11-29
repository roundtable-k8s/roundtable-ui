import type { Meta, StoryObj } from '@storybook/react'
import { SessionEntryCard } from './SessionEntryCard'
import type { SessionEntry } from '../hooks/useKnightSession'

const meta: Meta<typeof SessionEntryCard> = {
  title: 'Components/SessionEntryCard',
  component: SessionEntryCard,
  tags: ['autodocs'],
  args: { density: 'page' },
  argTypes: { density: { control: 'inline-radio', options: ['page', 'compact'] } },
  decorators: [(Story) => <div className="max-w-xl"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof SessionEntryCard>

const base: SessionEntry = { id: 'e1', parentId: null, type: 'message', timestamp: '2026-11-20T10:00:00Z' }

export const AssistantMessage: Story = {
  args: { entry: { ...base, role: 'assistant', text: 'I will start by reading the failing test and then fix the parser.', cost: 0.0123, tokens: { input: 1200, output: 340 } } },
}

export const ToolCall: Story = {
  args: { entry: { ...base, type: 'tool', toolName: 'Bash', input: 'go test ./...', output: 'ok  \tgithub.com/roundtable/api\t1.2s', cost: 0.0004, tokens: { input: 80, output: 20 } } },
}

export const CompactToolCall: Story = { args: { density: 'compact', entry: ToolCall.args!.entry } }

export const NoTextNoCost: Story = { args: { entry: { ...base, type: 'custom' } } }

export const LongContent: Story = {
  args: {
    entry: {
      ...base, type: 'tool', toolName: 'a_tool_with_a_rather_long_name_for_wrapping',
      text: 'Long assistant text without breaks. '.repeat(40),
      input: 'x'.repeat(600), output: 'line of output\n'.repeat(60), cost: 12.5, tokens: { input: 123456, output: 7890 },
    },
  },
}

export const LongContentCompact: Story = { args: { density: 'compact', entry: LongContent.args!.entry } }
