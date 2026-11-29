import type { Meta, StoryObj } from '@storybook/react'
import { SkillsSection } from './SkillsSection'
import { drawerWidth, narrowWidth } from '../../test/fixtures/knightDrawer'

const meta: Meta<typeof SkillsSection> = {
  title: 'Components/KnightDrawer/SkillsSection',
  component: SkillsSection,
  tags: ['autodocs'],
  decorators: [drawerWidth],
}
export default meta

type Story = StoryObj<typeof SkillsSection>

/** A handful of skills. */
export const Normal: Story = { args: { skills: ['nmap', 'nuclei', 'trivy', 'semgrep', 'osv-scanner'] } }

/** No skills: the drawer hides the section, so only the heading shows. */
export const Empty: Story = { args: { skills: [] } }

/** Many skills. */
export const Many: Story = { args: { skills: Array.from({ length: 60 }, (_, i) => `skill-${i}`) } }

/** A long unbroken skill name in a narrow box. */
export const LongNameNarrow: Story = {
  args: { skills: ['git', 'a-very-long-skill-name-from-the-arsenal-that-does-not-fit-on-one-line', 'docker'] },
  decorators: [narrowWidth],
}
