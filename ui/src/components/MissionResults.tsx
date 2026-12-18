import { SafeMarkdown } from './SafeMarkdown'
import { Collapsible } from './ui'
import { resultChains, type ResultChain, type ResultStep } from '../lib/missionResults'

// Stryker disable next-line StringLiteral: the classes only style the answer's Markdown; no text, key or URL depends on them
const markdownCls = 'prose prose-invert prose-sm max-w-none break-words text-sm text-gray-200'

function StepView({ step }: { step: ResultStep }) {
  return (
    <li className="space-y-1">
      {step.error && (
        <div role="alert" className="break-words rounded border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-300">
          <span className="font-medium">{step.name} failed:</span> <span className="whitespace-pre-wrap">{step.error}</span>
        </div>
      )}
      {step.output && (
        <Collapsible title={`Step ${step.name} output`}>
          {/* Stryker disable next-line StringLiteral: styling classes only; the step output text is asserted */}
          <div className={`${markdownCls} rounded border border-roundtable-steel/50 bg-roundtable-navy/50 p-2`}>
            <SafeMarkdown>{step.output}</SafeMarkdown>
          </div>
        </Collapsible>
      )}
    </li>
  )
}

function ChainView({ chain, heading }: { chain: ResultChain; heading: boolean }) {
  // A step whose output is the chain's answer would only repeat it.
  const steps = chain.steps
    .map(s => (s.output && chain.output && s.output.trim() === chain.output.trim() ? { ...s, output: undefined } : s))
    .filter(s => s.output || s.error)
  return (
    <div className="space-y-2">
      {heading && <h3 className="text-sm font-semibold text-roundtable-gold">{chain.name}</h3>}
      {chain.output
        ? <div className={markdownCls}><SafeMarkdown>{chain.output}</SafeMarkdown></div>
        : <p className="text-xs text-gray-400">No output.</p>}
      {steps.length > 0 && <ul aria-label={`${chain.name} steps`} className="space-y-2">{steps.map((s, i) => <StepView key={`${s.name}-${i}`} step={s} />)}</ul>}
    </div>
  )
}

/** A results document: each chain's answer as Markdown, step details collapsed, raw JSON behind a toggle. */
export function MissionResultsView({ data }: { data: unknown }) {
  const chains = resultChains(data)
  return (
    <div className="space-y-4">
      {chains.length === 0
        ? <p className="text-xs text-gray-400">No chain output in the results.</p>
        : chains.map(c => <ChainView key={c.name} chain={c} heading={chains.length > 1} />)}
      <Collapsible title="Raw results">
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded border border-roundtable-gold/20 bg-roundtable-navy p-3 text-xs text-gray-300">
          {JSON.stringify(data, null, 2)}
        </pre>
      </Collapsible>
    </div>
  )
}
