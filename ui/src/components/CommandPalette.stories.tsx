import { useEffect, useState } from 'react'
import type { Decorator, Meta, StoryObj } from '@storybook/react'
import { expect, userEvent, within } from '@storybook/test'
import { CommandPalette } from './CommandPalette'

// The lists are passed through the `sources` prop, so the palette fetches nothing.
// Only the Loading story fetches, against a stubbed fetch that never answers.
const pages = [
  { path: '/', label: 'Command Center' },
  { path: '/fleet', label: 'Fleet' },
  { path: '/chains', label: 'Chains' },
  { path: '/missions', label: 'Missions' },
  { path: '/schedules', label: 'Schedules' },
  { path: '/failed', label: 'Failed tasks' },
]

const sources = {
  knights: [
    { name: 'galahad', namespace: 'roundtable', domain: 'security' },
    { name: 'percival', namespace: 'roundtable', domain: 'dev' },
    { name: 'rt-ui', namespace: 'roundtable', domain: 'dev' },
  ],
  chains: [{ name: 'pr-pipeline-718', namespace: 'roundtable', phase: 'Running' }],
  schedules: [{ name: 'nightly-briefing', namespace: 'roundtable' }],
  missions: [{ name: 'security-audit-2026-11', phase: 'Active' }],
  triggers: [{ name: 'github-issue-opened', namespace: 'roundtable' }],
}

/** Replaces fetch with one that never answers while the story is mounted. */
const pendingFetch: Decorator = (Story) => {
  const [real] = useState(() => {
    const r = globalThis.fetch
    globalThis.fetch = () => new Promise<Response>(() => {})
    return r
  })
  useEffect(() => () => { globalThis.fetch = real }, [real])
  return <Story />
}

type Check = (body: ReturnType<typeof within>) => Promise<void>

/** Types `q` into the search box, then runs `check` against the page. */
const typeQuery = (q: string, check: Check) => async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  // The palette renders in a modal portal on document.body.
  const body = within(canvasElement.ownerDocument.body)
  const input = await body.findByRole('combobox')
  await userEvent.type(input, q)
  await expect(input).toHaveValue(q)
  await check(body)
}

const optionTexts = (body: ReturnType<typeof within>): string[] => body.queryAllByRole('option').map((o: HTMLElement) => o.textContent ?? '')

const meta: Meta<typeof CommandPalette> = {
  title: 'Components/CommandPalette',
  component: CommandPalette,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: { onClose: () => {}, pages, table: '', sources },
}
export default meta

type Story = StoryObj<typeof CommandPalette>

/** Just opened: an empty query lists the pages. */
export const Open: Story = {}

/** A query matching a knight, a chain and a mission. */
export const WithQuery: Story = {
  play: typeQuery('se', async (body) => {
    const texts = optionTexts(body)
    await expect(texts.some((t) => t.includes('security-audit-2026-11'))).toBe(true)
    await expect(texts.some((t) => t.includes('galahad'))).toBe(true)
    await expect(body.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true')
    await expect(body.queryByText('No matches')).not.toBeInTheDocument()
  }),
}

/** A query that matches nothing. */
export const NoMatches: Story = {
  play: typeQuery('zzz', async (body) => {
    await expect(body.queryAllByRole('option')).toHaveLength(0)
    await expect(body.getByText('No matches')).toBeInTheDocument()
  }),
}

/** Some lists failed to load: the warning names them, the rest still search. */
export const PartlyFailed: Story = {
  args: { sources: { knights: sources.knights, chains: [], schedules: [], missions: [], triggers: [] }, failed: ['chains', 'schedules'] },
  play: typeQuery('a', async (body) => {
    await expect(body.getByRole('alert')).toHaveTextContent('Could not load: chains, schedules')
    await expect(optionTexts(body).some((t) => t.includes('galahad'))).toBe(true)
  }),
}

/** Lists still loading (fetch is stubbed to never answer). */
export const Loading: Story = {
  args: { sources: undefined },
  decorators: [pendingFetch],
}

/** Stress: many entries with long names; at most 20 results, long text truncates. */
export const ManyLongNames: Story = {
  args: {
    sources: {
      knights: Array.from({ length: 40 }, (_, i) => ({
        name: `knight-with-a-very-long-descriptive-name-number-${i + 1}`,
        namespace: 'roundtable-production-cluster-eu-west',
        domain: 'security-and-compliance',
      })),
    },
  },
  play: typeQuery('knight', async (body) => {
    await expect(body.getAllByRole('option')).toHaveLength(20)
  }),
}
