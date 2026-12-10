import type { Meta, StoryObj } from '@storybook/react'
import { SafeMarkdown } from './SafeMarkdown'

const meta: Meta<typeof SafeMarkdown> = {
  title: 'Components/SafeMarkdown',
  component: SafeMarkdown,
  tags: ['autodocs'],
  // The same wrapper the schedule result view uses.
  decorators: [(Story) => <div className="prose prose-invert prose-sm max-w-none"><Story /></div>],
}
export default meta

type Story = StoryObj<typeof SafeMarkdown>

/** A typical briefing: headings, lists, code and an http link. */
export const Briefing: Story = {
  args: {
    children: [
      '# Overnight briefing',
      '',
      'Three chains **succeeded**, one _failed_.',
      '',
      '- galahad: 4 tasks',
      '- percival: 2 tasks',
      '',
      'Run `kubectl get knights` to check. See [the run](https://example.com/runs/42).',
      '',
      '```',
      'exit status 1',
      '```',
    ].join('\n'),
  },
}

/** Raw HTML is dropped, javascript: links become plain text and images show their alt text only. */
export const UnsafeInput: Story = {
  args: {
    children: [
      'Before <b>raw html</b> after.',
      '',
      '[click me](javascript:alert(1)) and ![tracking pixel](https://example.com/p.png)',
    ].join('\n'),
  },
}

/** Empty markdown renders nothing. */
export const Empty: Story = {
  parameters: { rules: { skip: ['visible-content'], reason: 'Empty markdown renders nothing.' } },
  args: { children: '' },
}

/** Stress: a long table and an unbroken URL in a narrow column. */
export const LongNarrow: Story = {
  args: {
    children: [
      '| knight | tasks | cost |',
      '| --- | --- | --- |',
      ...Array.from({ length: 12 }, (_, i) => `| knight-${i + 1} | ${i * 3} | $${(i * 0.37).toFixed(2)} |`),
      '',
      'https://example.com/' + 'a'.repeat(200),
    ].join('\n'),
  },
  decorators: [(Story) => <div className="w-64 overflow-x-auto"><Story /></div>],
}
