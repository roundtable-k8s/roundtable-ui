import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Bell } from 'lucide-react'
import { PageHeader } from './index'

describe('PageHeader', () => {
  it('shows the title as a heading and renders its actions', () => {
    render(<PageHeader icon={Bell} title="Things"><button>Act</button></PageHeader>)
    expect(screen.getByRole('heading', { name: 'Things' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Act' })).toBeInTheDocument()
  })
})
