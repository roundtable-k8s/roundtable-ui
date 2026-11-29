import type { Meta, StoryObj } from '@storybook/react'
import { KnightCardSection, KnightIsolationSection } from './CardSections'
import type { CardEntry } from '../../lib/cards'
import { galahadCard, patsyCard } from '../../test/fixtures/cards'
import { isolated, notEnforced, optedOut } from '../../test/fixtures/isolation'
import { drawerWidth, narrowWidth, LONG_MODEL } from '../../test/fixtures/knightDrawer'

// Both sections of CardSections.tsx: the agent card and the isolation summary.
const meta: Meta = {
  title: 'Components/KnightDrawer/CardSections',
  tags: ['autodocs'],
  decorators: [drawerWidth],
}
export default meta

type Story = StoryObj

const notLiveCard: CardEntry = { ...galahadCard, live: false, stats: null }

const bareCard: CardEntry = {
  table: 'personal',
  knight: 'bors',
  live: false,
  stats: null,
  card: { name: 'bors', skills: [], roundtable: { table: 'personal', knight: 'bors', domain: 'ops' } },
}

const stressCard: CardEntry = {
  ...galahadCard,
  card: {
    ...galahadCard.card,
    description: 'Security analyst. '.repeat(20).trim(),
    skills: Array.from({ length: 12 }, (_, i) => ({
      id: `skill-${i}`,
      name: `a-rather-long-skill-identifier-number-${i}`,
      description: i % 3 === 0 ? 'A skill description that runs well past the width of the drawer so it has to wrap onto several lines.' : undefined,
      tags: ['security', 'triage', 'reporting', 'cve'].slice(0, (i % 4) + 1),
    })),
    roundtable: {
      ...galahadCard.card.roundtable,
      model: LONG_MODEL,
      taskSubject: 'fleet-a.tasks.security.galahad.with.a.very.long.subject.name',
      tools: ['nmap', 'whois', 'nuclei', 'trivy', 'semgrep', 'osv-scanner', 'grype', 'syft', 'dig', 'curl'],
    },
  },
}

/** A live knight with load from STATS and two skills. */
export const Card: Story = { render: () => <KnightCardSection entry={galahadCard} /> }

/** A suspended knight: card kept, nothing answering. */
export const CardSuspended: Story = { render: () => <KnightCardSection entry={patsyCard} /> }

/** Not live: no STATS, load falls back to the CRD concurrency. */
export const CardNotLive: Story = { render: () => <KnightCardSection entry={notLiveCard} fallbackMax={5} /> }

/** A card with no description, model, tools or skills, and no load. */
export const CardEmpty: Story = { render: () => <KnightCardSection entry={bareCard} /> }

/** Long description, long model and subject, many tools and skills. */
export const CardStress: Story = { render: () => <KnightCardSection entry={stressCard} /> }

/** The stress card in a narrow box. */
export const CardNarrow: Story = { render: () => <KnightCardSection entry={stressCard} />, decorators: [narrowWidth] }

/** gVisor and hostname rules applied. */
export const Isolated: Story = { render: () => <KnightIsolationSection isolation={isolated} /> }

/** Opted out of egress isolation, with its reason. */
export const IsolationOptedOut: Story = { render: () => <KnightIsolationSection isolation={optedOut} /> }

/** Not enforced: the CiliumNetworkPolicy API is missing. */
export const IsolationNotEnforced: Story = { render: () => <KnightIsolationSection isolation={notEnforced} /> }

/** Nothing reported: no RuntimeClass, no egress policy. */
export const IsolationUnknown: Story = {
  render: () => <KnightIsolationSection isolation={{ state: 'unknown', hostnameRulesEnforced: false }} />,
}

/** Many hosts, ports and services in a narrow box. */
export const IsolationStress: Story = {
  decorators: [narrowWidth],
  render: () => (
    <KnightIsolationSection
      isolation={{
        ...isolated,
        egress: {
          allowedHosts: Array.from({ length: 15 }, (_, i) => `service-${i}.internal.example-corporation.com`),
          allowedPorts: [22, 80, 443, 5432, 6379, 8080, 8443, 9090],
          allowedServices: Array.from({ length: 6 }, (_, i) => ({ name: `backend-${i}`, namespace: 'platform', ports: [8080, 9090] })),
          source: 'knight',
        },
      }}
    />
  ),
}
