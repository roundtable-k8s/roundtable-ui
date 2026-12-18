import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SkillsSection } from './SkillsSection'

const BLUE = 'bg-blue-500/10'
const PURPLE = 'bg-purple-500/10'

function chip(name: string): HTMLElement {
  return screen.getByText(name)
}

describe('SkillsSection', () => {
  it('shows the number of skills in its title', () => {
    render(<SkillsSection skills={['nmap', 'nuclei', 'trivy']} />)
    expect(screen.getByRole('heading', { name: 'Skills (3)' })).toBeInTheDocument()
  })

  it('shows a zero count and no chips when given no skills', () => {
    const { container } = render(<SkillsSection skills={[]} />)
    expect(screen.getByRole('heading', { name: 'Skills (0)' })).toBeInTheDocument()
    expect(container.querySelectorAll('span.inline-flex')).toHaveLength(0)
  })

  it('renders every skill it is given, as its own chip', () => {
    const skills = ['nmap', 'nuclei', 'trivy', 'semgrep']
    render(<SkillsSection skills={skills} />)
    for (const skill of skills) {
      expect(chip(skill)).toBeInTheDocument()
    }
    expect(screen.getAllByText(/^(nmap|nuclei|trivy|semgrep)$/)).toHaveLength(4)
  })

  it('alternates blue and purple chips, starting with blue', () => {
    render(<SkillsSection skills={['nmap', 'nuclei', 'trivy', 'semgrep', 'git']} />)
    expect(chip('nmap')).toHaveClass(BLUE)
    expect(chip('nuclei')).toHaveClass(PURPLE)
    expect(chip('trivy')).toHaveClass(BLUE)
    expect(chip('semgrep')).toHaveClass(PURPLE)
    expect(chip('git')).toHaveClass(BLUE)
  })

  it('never gives a chip both colours', () => {
    render(<SkillsSection skills={['nmap', 'nuclei']} />)
    expect(chip('nmap')).not.toHaveClass(PURPLE)
    expect(chip('nuclei')).not.toHaveClass(BLUE)
  })

  it('keeps long unbroken skill names inside their chip by wrapping them', () => {
    const long = 'a-very-long-skill-name-from-the-arsenal-that-does-not-fit-on-one-line'
    render(<SkillsSection skills={[long]} />)
    expect(chip(long)).toHaveClass('inline-flex', 'break-all')
  })
})
