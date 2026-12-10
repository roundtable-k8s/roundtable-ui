import type { Meta, StoryObj } from '@storybook/react'
import { UntrustedText } from './UntrustedText'

const meta: Meta<typeof UntrustedText> = {
  title: 'Components/UntrustedText',
  component: UntrustedText,
  tags: ['autodocs'],
  args: { className: 'text-xs text-gray-200 whitespace-pre-wrap font-mono' },
}
export default meta

type Story = StoryObj<typeof UntrustedText>

/** Plain tool output. */
export const Plain: Story = {
  args: { text: 'Ran go test ./...\nok  \tgithub.com/roundtable-k8s/roundtable-ui/api\t0.412s' },
}

/** ANSI colour codes and control characters are stripped; HTML is shown as text, not rendered. */
export const AnsiAndHtml: Story = {
  args: { text: '\u001b[31mFAIL\u001b[0m build\u0007 <script>alert(1)</script> <b>not bold</b>' },
}

/** As an inline paragraph rather than a pre block. */
export const AsParagraph: Story = {
  args: { as: 'p', className: 'text-sm text-gray-300', text: 'The knight answered: all checks passed.' },
}

/** Missing content renders an empty element. */
export const Empty: Story = {
  parameters: { rules: { skip: ['visible-content'], reason: 'Empty text renders nothing.' } },
  args: { text: undefined },
}

/** A non-string value (an object from a tool result) is shown as text. */
export const NonString: Story = {
  args: { text: { ok: true, files: ['a.go', 'b.go'] } },
}

/** Stress: content longer than collapseAfter is cut behind a "Show all" toggle. */
export const LongCollapsed: Story = {
  args: {
    collapseAfter: 200,
    text: Array.from({ length: 60 }, (_, i) => `line ${i + 1}: ${'x'.repeat(40)}`).join('\n'),
  },
}

/** Stress: one very long unbroken token in a narrow box. */
export const LongTokenNarrow: Story = {
  args: { text: 'sha256:' + 'f'.repeat(300), className: 'text-xs text-gray-200 whitespace-pre-wrap break-all font-mono' },
  decorators: [(Story) => <div className="w-48"><Story /></div>],
}
