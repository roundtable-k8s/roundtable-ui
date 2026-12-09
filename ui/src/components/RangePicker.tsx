import type { RangeOption } from '../lib/history'

/** A small radio group for choosing the time range of a trend chart. Shared by every page that shows history. */
export function RangePicker({ options, value, onChange, label = 'Time range' }: {
  options: RangeOption[]
  value: string
  onChange: (key: string) => void
  label?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-roundtable-steel overflow-hidden text-xs">
      {options.map((o) => {
        const on = o.key === value
        return (
          // eslint-disable-next-line no-restricted-syntax -- segmented control, not a design-system button
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.key)}
            className={`px-2 py-1 transition-colors ${on ? 'bg-roundtable-gold/20 text-roundtable-gold' : 'text-gray-400 hover:text-gray-200'}`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
