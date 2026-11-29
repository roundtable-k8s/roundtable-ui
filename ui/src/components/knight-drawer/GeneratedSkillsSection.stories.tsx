import type { Meta, StoryObj } from '@storybook/react'
import { GeneratedSkillsSection } from './GeneratedSkillsSection'
import { drawerWidth, narrowWidth } from '../../test/fixtures/knightDrawer'

const meta: Meta<typeof GeneratedSkillsSection> = {
  title: 'Components/KnightDrawer/GeneratedSkillsSection',
  component: GeneratedSkillsSection,
  tags: ['autodocs'],
  decorators: [drawerWidth],
}
export default meta

type Story = StoryObj<typeof GeneratedSkillsSection>

const skills = [
  { name: 'vulnerability-scan', content: 'Comprehensive vulnerability scanning across all network endpoints using nmap and nuclei.' },
  { name: 'container-audit', content: 'Audit container images for security vulnerabilities using Trivy and OSV Scanner.' },
]

/** Two collapsed skills. */
export const Normal: Story = { args: { generatedSkills: skills } }

/** No skills: the drawer hides the section, so only the heading shows. */
export const Empty: Story = { args: { generatedSkills: [] } }

/** Many skills, one with a long body and long unbroken lines, narrow box. */
export const StressNarrow: Story = {
  args: {
    generatedSkills: [
      {
        name: 'a-generated-skill-with-a-name-long-enough-to-need-wrapping-in-the-drawer',
        content: `---\nname: long\n---\n${'Step: run the scanner and file the result. '.repeat(40)}\n${'x'.repeat(300)}`,
      },
      ...Array.from({ length: 10 }, (_, i) => ({ name: `skill-${i}`, content: `Body of skill ${i}.` })),
    ],
  },
  decorators: [narrowWidth],
}
