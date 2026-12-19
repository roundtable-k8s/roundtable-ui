import { Search, X } from 'lucide-react'
import { isSkillFilterActive, type SkillFilter as SkillFilterValue } from '../lib/cards'
import { sanitizeText } from '../lib/untrusted'
import { Button } from './ui'

interface Props {
  /** Skill tags offered as one-click filters. */
  tags: string[]
  value: SkillFilterValue
  onChange: (next: SkillFilterValue) => void
  /** Knights shown / total, for the result count. */
  shown?: number
  total?: number
}

/** Fleet skill filter (#243): free text over skills, or one skill tag. */
export function SkillFilter({ tags, value, onChange, shown, total }: Props) {
  const active = isSkillFilterActive(value)
  return (
    <div className="mb-6 flex flex-wrap items-center gap-2" role="search" aria-label="Filter knights by skill">
      <div className="relative">
        <Search className="w-4 h-4 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          aria-label="Filter by skill"
          value={value.text ?? ''}
          onChange={(e) => onChange({ ...value, text: e.target.value })}
          placeholder="Filter by skill…"
          className="bg-roundtable-navy border border-roundtable-steel rounded-lg pl-8 pr-3 py-1.5 text-sm text-white placeholder-gray-400 focus:border-roundtable-gold/50 focus:outline-none w-56"
        />
      </div>
      {tags.map((tag) => {
        const selected = value.tag === tag
        return (
          // eslint-disable-next-line no-restricted-syntax -- chip toggle (tag filter), not a design-system button
          <button
            key={tag}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange({ ...value, tag: selected ? undefined : tag })}
            // Stryker disable next-line StringLiteral: a class name string is styling only; the selected state is asserted through aria-pressed
            className={`text-xs px-2 py-1 rounded-full border transition-colors ${
              selected
                // Stryker disable next-line StringLiteral: a class name string is styling only; the selected state is asserted through aria-pressed
                ? 'bg-roundtable-gold/20 text-roundtable-gold border-roundtable-gold/40'
                // Stryker disable next-line StringLiteral: a class name string is styling only; the selected state is asserted through aria-pressed
                : 'bg-roundtable-slate text-gray-400 border-roundtable-steel hover:text-gray-200'
            }`}
          >
            {sanitizeText(tag)}
          </button>
        )
      })}
      {active && (
        <>
          {shown !== undefined && total !== undefined && (
            <span className="text-xs text-gray-400">{shown} of {total} knights</span>
          )}
          <Button tone="ghost" size="sm" onClick={() => onChange({})} icon={<X className="w-3 h-3" />}>
            Clear
          </Button>
        </>
      )}
    </div>
  )
}
