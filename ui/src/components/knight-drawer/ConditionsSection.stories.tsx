import type { Meta, StoryObj } from '@storybook/react'
import { ConditionsSection } from './ConditionsSection'
import { conditions, drawerWidth, narrowWidth } from '../../test/fixtures/knightDrawer'

const meta: Meta<typeof ConditionsSection> = {
  title: 'Components/KnightDrawer/ConditionsSection',
  component: ConditionsSection,
  tags: ['autodocs'],
  decorators: [drawerWidth],
}
export default meta

type Story = StoryObj<typeof ConditionsSection>

/** True, False and Unknown conditions. */
export const Normal: Story = { args: { conditions } }

/** No conditions: the drawer hides the section, so this is the bare table. */
export const Empty: Story = { args: { conditions: [] } }

/** Many rows with long reasons. */
export const ManyRowsLongReasons: Story = {
  args: {
    conditions: Array.from({ length: 12 }, (_, i) => ({
      type: `Condition${i}`,
      status: ['True', 'False', 'Unknown'][i % 3],
      reason: i % 2 ? undefined : 'AVeryLongCamelCaseReasonThatTheControllerChoseToReportForThisCondition',
      message: i % 2 ? 'a message used because no reason was given' : undefined,
    })),
  },
}

/** Narrow box: the Reason column is hidden below the sm breakpoint. */
export const Narrow: Story = { args: { conditions }, decorators: [narrowWidth] }
