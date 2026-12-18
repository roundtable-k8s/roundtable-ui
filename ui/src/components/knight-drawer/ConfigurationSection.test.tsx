import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ConfigurationSection } from './ConfigurationSection'
import { baseKnight, fullKnight } from '../../test/fixtures/knightDrawer'

describe('ConfigurationSection', () => {
  it('shows the Configuration heading', () => {
    render(<ConfigurationSection knightDetail={baseKnight} />)
    expect(screen.getByText('Configuration')).toBeInTheDocument()
  })

  it('shows no rows for a knight with no configuration set', () => {
    render(<ConfigurationSection knightDetail={baseKnight} />)
    expect(screen.queryByText('Status')).not.toBeInTheDocument()
    expect(screen.queryByText('Model')).not.toBeInTheDocument()
    expect(screen.queryByText('Runtime')).not.toBeInTheDocument()
    expect(screen.queryByText('Concurrency Limit')).not.toBeInTheDocument()
    expect(screen.queryByText('Task Timeout')).not.toBeInTheDocument()
  })

  it('shows model, runtime, concurrency and timeout values when set', () => {
    render(<ConfigurationSection knightDetail={fullKnight} />)
    expect(screen.getByText('Model')).toBeInTheDocument()
    expect(screen.getByText(fullKnight.model!)).toBeInTheDocument()
    expect(screen.getByText('Runtime')).toBeInTheDocument()
    expect(screen.getByText('deployment')).toBeInTheDocument()
    expect(screen.getByText('Concurrency Limit')).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
    expect(screen.getByText('Task Timeout')).toBeInTheDocument()
    expect(screen.getByText('600s')).toBeInTheDocument()
  })

  it('hides the Suspended status for a knight that is not suspended', () => {
    render(<ConfigurationSection knightDetail={{ ...fullKnight, suspend: false }} />)
    expect(screen.queryByText('Status')).not.toBeInTheDocument()
    expect(screen.queryByText('Suspended')).not.toBeInTheDocument()
  })

  it('shows the Suspended status when the knight is suspended', () => {
    render(<ConfigurationSection knightDetail={{ ...baseKnight, suspend: true }} />)
    expect(screen.getByText('Status')).toBeInTheDocument()
    expect(screen.getByText('Suspended')).toBeInTheDocument()
  })

  it('hides the Model row when no model is set', () => {
    render(<ConfigurationSection knightDetail={{ ...baseKnight, runtime: 'deployment' }} />)
    expect(screen.queryByText('Model')).not.toBeInTheDocument()
    expect(screen.getByText('Runtime')).toBeInTheDocument()
  })

  it('hides the Runtime row when no runtime is set', () => {
    render(<ConfigurationSection knightDetail={{ ...baseKnight, model: 'claude-sonnet-4-20250514' }} />)
    expect(screen.queryByText('Runtime')).not.toBeInTheDocument()
    expect(screen.getByText('Model')).toBeInTheDocument()
  })

  it('shows the runtime name for a sandbox knight', () => {
    render(<ConfigurationSection knightDetail={{ ...baseKnight, runtime: 'sandbox' }} />)
    expect(screen.getByText('sandbox')).toBeInTheDocument()
  })

  it('shows a concurrency limit of zero', () => {
    render(<ConfigurationSection knightDetail={{ ...baseKnight, concurrency: 0 }} />)
    expect(screen.getByText('Concurrency Limit')).toBeInTheDocument()
    expect(screen.getByText('0')).toBeInTheDocument()
  })

  it('hides the concurrency limit when none is set', () => {
    render(<ConfigurationSection knightDetail={baseKnight} />)
    expect(screen.queryByText('Concurrency Limit')).not.toBeInTheDocument()
  })

  it('hides the task timeout when none is set', () => {
    render(<ConfigurationSection knightDetail={{ ...baseKnight, concurrency: 2 }} />)
    expect(screen.queryByText('Task Timeout')).not.toBeInTheDocument()
    expect(screen.getByText('Concurrency Limit')).toBeInTheDocument()
  })
})
