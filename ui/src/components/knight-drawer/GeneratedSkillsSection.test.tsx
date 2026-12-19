import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { GeneratedSkillsSection } from './GeneratedSkillsSection'

type Skills = Parameters<typeof GeneratedSkillsSection>[0]['generatedSkills']

const skills: Skills = [
  { name: 'vulnerability-scan', content: 'Scan endpoints with nmap.' },
  { name: 'container-audit', content: 'Audit images with Trivy.' },
]

describe('GeneratedSkillsSection', () => {
  it('shows the heading with the number of skills', () => {
    render(<GeneratedSkillsSection generatedSkills={skills} />)
    expect(screen.getByRole('heading', { name: 'Generated Skills (2)' })).toBeInTheDocument()
  })

  it('lists every skill by name, in order', () => {
    render(<GeneratedSkillsSection generatedSkills={skills} />)
    const names = screen.getAllByText(/^(vulnerability-scan|container-audit)$/).map((el) => el.textContent)
    expect(names).toEqual(['vulnerability-scan', 'container-audit'])
    expect(screen.getByText('vulnerability-scan').closest('details')).not.toBeNull()
    expect(screen.getByText('container-audit').closest('details')).not.toBeNull()
  })

  it('shows each skill body in its own section', () => {
    render(<GeneratedSkillsSection generatedSkills={skills} />)
    expect(screen.getByText('Scan endpoints with nmap.').closest('details')).toHaveTextContent('vulnerability-scan')
    expect(screen.getByText('Audit images with Trivy.').closest('details')).toHaveTextContent('container-audit')
  })

  it('strips ANSI escape codes and control characters from the body', () => {
    render(
      <GeneratedSkillsSection
        generatedSkills={[{ name: 'colored', content: '\u001b[31mred\u001b[0m text\u0007' }]}
      />,
    )
    const body = screen.getByText('red text')
    expect(body.tagName).toBe('PRE')
    expect(body.textContent).not.toMatch(/\u001b|\u0007/)
  })

  it('renders nothing but the heading when the list is empty', () => {
    render(<GeneratedSkillsSection generatedSkills={[]} />)
    expect(screen.getByRole('heading', { name: 'Generated Skills (0)' })).toBeInTheDocument()
    expect(screen.queryByText('vulnerability-scan')).not.toBeInTheDocument()
    expect(document.querySelector('details')).toBeNull()
  })
})
