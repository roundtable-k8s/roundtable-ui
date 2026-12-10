import type { Meta, StoryObj } from '@storybook/react'
import { KnightUsageSection } from './KnightUsageSection'
import { baseKnight, drawerWidth } from '../../test/fixtures/knightDrawer'
import { stubFetch } from '../../test/storyFetch'
import { USAGE_NOW, usageByStatus, usageEmpty } from '../../test/fixtures/usage'

const meta: Meta<typeof KnightUsageSection> = {
  title: 'Components/KnightDrawer/KnightUsageSection',
  component: KnightUsageSection,
  tags: ['autodocs'],
  decorators: [drawerWidth],
  args: { knight: baseKnight, now: USAGE_NOW },
}
export default meta
type Story = StoryObj<typeof KnightUsageSection>

export const Full: Story = { decorators: [stubFetch({ '/api/usage': { json: usageByStatus } })] }
export const Empty: Story = { decorators: [stubFetch({ '/api/usage': { json: usageEmpty } })] }
export const NotAvailable: Story = {
  parameters: { rules: { skip: ['visible-content'], reason: 'Usage not available: the section renders nothing by design.' } },
  decorators: [stubFetch({ '/api/usage': { status: 503, body: '{"error":"usage not available"}' } })],
}

