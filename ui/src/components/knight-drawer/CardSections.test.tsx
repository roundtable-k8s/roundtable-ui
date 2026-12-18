import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { KnightCardSection, KnightIsolationSection } from './CardSections'
import type { CardEntry } from '../../lib/cards'
import type { KnightIsolation } from '../../hooks/useFleet'
import { galahadCard } from '../../test/fixtures/cards'
import { isolated, notEnforced, optedOut } from '../../test/fixtures/isolation'

function withRoundtable(patch: Partial<CardEntry['card']['roundtable']>, cardPatch: Partial<CardEntry['card']> = {}): CardEntry {
  return {
    ...galahadCard,
    card: { ...galahadCard.card, ...cardPatch, roundtable: { ...galahadCard.card.roundtable, ...patch } },
  }
}

describe('KnightCardSection state and load', () => {
  it('labels Live, Suspended and Not live states', () => {
    const { unmount } = render(<KnightCardSection entry={galahadCard} />)
    expect(screen.getByText('Live')).toBeInTheDocument()
    unmount()
    const { unmount: unmountNotLive } = render(<KnightCardSection entry={{ ...galahadCard, live: false }} />)
    expect(screen.getByText('Not live')).toBeInTheDocument()
    unmountNotLive()
    render(<KnightCardSection entry={withRoundtable({ suspended: true })} />)
    expect(screen.getByText('Suspended')).toBeInTheDocument()
  })

  it('shows a question mark for an unknown maximum and no fallback', () => {
    const entry: CardEntry = {
      ...galahadCard,
      stats: { name: 'roundtable-knight', endpoints: [{ name: 'card', data: { activeTasks: 2 } }] },
    }
    render(<KnightCardSection entry={entry} />)
    expect(screen.getByText('2 / ? active')).toBeInTheDocument()
  })

  it('shows the description as a paragraph and omits it when absent', () => {
    const { unmount } = render(<KnightCardSection entry={galahadCard} />)
    expect(screen.getByText('Security analyst: CVE triage and the daily security brief.').tagName).toBe('P')
    unmount()
    const { container } = render(<KnightCardSection entry={withRoundtable({}, { description: undefined, skills: [] })} />)
    expect(container.querySelector('p')).toBeNull()
  })

  it('omits the model, task subject and tools rows when they are unset', () => {
    render(<KnightCardSection entry={withRoundtable({ model: undefined, taskSubject: undefined, tools: undefined })} />)
    expect(screen.queryByText('Model')).toBeNull()
    expect(screen.queryByText('Task subject')).toBeNull()
    expect(screen.queryByText('Tools')).toBeNull()
  })

  it('omits the tools row for an empty tool list', () => {
    render(<KnightCardSection entry={withRoundtable({ tools: [] })} />)
    expect(screen.queryByText('Tools')).toBeNull()
  })

  it('omits the skills section when the card lists no skills', () => {
    render(<KnightCardSection entry={withRoundtable({}, { skills: [] })} />)
    expect(screen.queryByText(/^Skills \(/)).toBeNull()
  })

  it('renders a skill without tags or description as its name only', () => {
    render(<KnightCardSection entry={withRoundtable({}, { skills: [{ name: 'bare' }] })} />)
    const row = screen.getByText('bare').parentElement!
    expect(row.childElementCount).toBe(1)
    expect(row.parentElement!.childElementCount).toBe(1)
  })

  it('renders a skill with an empty tag list as its name only', () => {
    render(<KnightCardSection entry={withRoundtable({}, { skills: [{ name: 'bare', tags: [] }] })} />)
    const row = screen.getByText('bare').parentElement!
    expect(row.childElementCount).toBe(1)
  })

  it('does not warn about duplicate keys when skills share a name but have distinct ids', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<KnightCardSection entry={withRoundtable({}, { skills: [{ id: 'a', name: 'same' }, { id: 'b', name: 'same' }] })} />)
    expect(screen.getAllByText('same')).toHaveLength(2)
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe('KnightIsolationSection warnings and opt-outs', () => {
  it('explains a missing egress policy without throwing when egressRestricted is absent', () => {
    render(<KnightIsolationSection isolation={{ ...notEnforced, egressRestricted: undefined, reason: undefined }} />)
    expect(screen.getByTestId('hostname-warning')).toHaveTextContent(
      'Hostname rules are not enforced: no egress policy applies to this knight.',
    )
  })

  it('names the reason and message of another unenforced state', () => {
    const iso: KnightIsolation = {
      ...notEnforced,
      egressRestricted: { type: 'EgressRestricted', status: 'False', reason: 'ServiceNotFound', message: 'nats service missing' },
    }
    render(<KnightIsolationSection isolation={iso} />)
    expect(screen.getByTestId('hostname-warning')).toHaveTextContent(
      'Hostname rules are not enforced (ServiceNotFound): nats service missing',
    )
    expect(screen.getByText('nats service missing')).toBeInTheDocument()
  })

  it('names the reason without a colon when there is no message', () => {
    const iso: KnightIsolation = {
      ...notEnforced,
      egressRestricted: { type: 'EgressRestricted', status: 'False', reason: 'ServiceNotFound' },
    }
    render(<KnightIsolationSection isolation={iso} />)
    expect(screen.getByTestId('hostname-warning').textContent).toBe('Hostname rules are not enforced (ServiceNotFound)')
  })

  it('shows the egressRestricted message only when the service is missing', () => {
    const iso: KnightIsolation = {
      ...isolated,
      hostnameRulesEnforced: true,
      egressRestricted: { type: 'EgressRestricted', status: 'True', reason: 'FQDNPolicyApplied', message: 'applied to two hosts' },
    }
    render(<KnightIsolationSection isolation={iso} />)
    expect(screen.queryByText('applied to two hosts')).toBeNull()
  })

  it('omits the not-enforced box for an isolated knight', () => {
    render(<KnightIsolationSection isolation={isolated} />)
    expect(screen.queryByText(/^Not enforced/)).toBeNull()
  })

  it('shows the not-enforced box with its message, and with its reason when given', () => {
    const { unmount } = render(
      <KnightIsolationSection isolation={{ state: 'not-enforced', hostnameRulesEnforced: false, message: 'no policy API' }} />,
    )
    expect(screen.getByText('Not enforced: no policy API')).toBeInTheDocument()
    unmount()
    render(<KnightIsolationSection isolation={notEnforced} />)
    expect(screen.getByText('Not enforced (FQDNPolicyUnavailable): cilium.io/v2 CiliumNetworkPolicy is not served')).toBeInTheDocument()
  })

  it('shows only the reason when the not-enforced state has no message', () => {
    render(<KnightIsolationSection isolation={{ state: 'not-enforced', hostnameRulesEnforced: false, reason: 'X' }} />)
    expect(screen.getByText('Not enforced (X)')).toBeInTheDocument()
  })

  it('says none given when an opt-out has no reason and no message', () => {
    render(<KnightIsolationSection isolation={{ ...optedOut, optOutReason: undefined, message: undefined }} />)
    expect(screen.getByText('Reason: none given')).toBeInTheDocument()
  })

  it('lists only the opt-outs that apply, and omits the list when there are none', () => {
    const { unmount } = render(<KnightIsolationSection isolation={{ ...optedOut, egressOptOut: false, runtimeOptOut: true }} />)
    expect(screen.getByText('Opted out (runtime: none)')).toBeInTheDocument()
    unmount()
    render(<KnightIsolationSection isolation={{ ...optedOut, egressOptOut: false }} />)
    expect(screen.getByText('Opted out')).toBeInTheDocument()
  })

  it('shows the opt-out block only for an opted-out knight', () => {
    const { unmount } = render(<KnightIsolationSection isolation={optedOut} />)
    expect(screen.getByText('Opted out (egress: unrestricted)')).toBeInTheDocument()
    unmount()
    render(<KnightIsolationSection isolation={isolated} />)
    expect(screen.queryByText(/^Opted out/)).toBeNull()
  })

  it('says none when the runtime is opted out and not reported otherwise', () => {
    const { unmount } = render(
      <KnightIsolationSection isolation={{ state: 'opted-out', hostnameRulesEnforced: false, runtimeOptOut: true }} />,
    )
    expect(screen.getByText('none (cluster default runtime)')).toBeInTheDocument()
    unmount()
    render(<KnightIsolationSection isolation={{ state: 'unknown', hostnameRulesEnforced: false }} />)
    expect(screen.getByText('not reported')).toBeInTheDocument()
  })
})

describe('KnightIsolationSection egress lists', () => {
  it('shows a dash for an empty port list and none for empty services', () => {
    const egress = { ...isolated.egress!, allowedPorts: [], allowedServices: [] }
    render(<KnightIsolationSection isolation={{ ...isolated, egress }} />)
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.getByText('none')).toBeInTheDocument()
  })

  it('labels a service without namespace and joins its ports with commas', () => {
    const egress = { ...isolated.egress!, allowedServices: [{ name: 'api', ports: [80, 8080] }] }
    render(<KnightIsolationSection isolation={{ ...isolated, egress }} />)
    expect(screen.getByText('api:80,8080')).toBeInTheDocument()
  })

  it('labels a service with its namespace', () => {
    render(<KnightIsolationSection isolation={isolated} />)
    expect(screen.getByText('nats/nats:4222')).toBeInTheDocument()
  })

  it('explains an inherited table allowlist only for the table source', () => {
    render(<KnightIsolationSection isolation={notEnforced} />)
    expect(screen.getByText('Allowlist inherited from the RoundTable default.')).toBeInTheDocument()
    expect(screen.queryByText(/^No allowlist set/)).toBeNull()
  })

  it('explains the operator default only for the default source', () => {
    const egress = { allowedHosts: [], allowedPorts: [], allowedServices: [], source: 'default' as const }
    render(<KnightIsolationSection isolation={{ ...isolated, egress }} />)
    expect(screen.getByText('No allowlist set: the operator default applies.')).toBeInTheDocument()
    expect(screen.queryByText(/^Allowlist inherited/)).toBeNull()
  })
})
