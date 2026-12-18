import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'

export interface TabDef { id: string; label: string }

/**
 * Tab strip that keeps the selected tab in the `?tab=` URL parameter (other
 * parameters stay). Roving tabindex, ArrowLeft/Right/Home/End move and select.
 * `clear` names parameters dropped when the tab changes (a tab's own filters).
 * `children(selectedId)` renders the panel. The first tab is the default.
 */
export function Tabs({ tabs, children, label, clear }: { tabs: TabDef[]; children: (selected: string) => ReactNode; label?: string; clear?: readonly string[] }) {
  const [params, setParams] = useSearchParams()
  const base = useId()
  // Stryker disable next-line ArrayDeclaration: the ref slots are filled by the ref callbacks on every render before any key press, so the starting list is never read
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const asked = params.get('tab')
  const selected = tabs.find(t => t.id === asked)?.id ?? tabs[0]?.id ?? ''
  const idOf = (id: string) => `${base}-${id}`

  // Stryker disable next-line BooleanLiteral: a mouse click focuses the button in the browser by itself (Safari does not); only keyboard moves need the explicit focus, and the arrow tests assert it
  const select = (id: string, focus = false) => {
    const next = new URLSearchParams(params)
    next.set('tab', id)
    // Stryker disable next-line ArrayDeclaration: the fallback is read only when clear is missing; a made-up parameter name in it would delete nothing
    for (const k of clear ?? []) next.delete(k)
    setParams(next, { replace: true })
    // Stryker disable next-line ConditionalExpression,OptionalChaining: forcing this branch only changes clicks, where focus is left to the browser (see above); the index is always a rendered tab, so its ref is set
    if (focus) refs.current[tabs.findIndex(t => t.id === id)]?.focus()
  }

  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const last = tabs.length - 1
    const to = e.key === 'ArrowRight' ? (i === last ? 0 : i + 1)
      : e.key === 'ArrowLeft' ? (i === 0 ? last : i - 1)
      : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1
    if (to < 0) return
    e.preventDefault()
    select(tabs[to].id, true)
  }

  return (
    <div>
      <div role="tablist" aria-label={label} className="mb-4 flex border-b border-roundtable-steel">
        {tabs.map((t, i) => {
          const on = t.id === selected
          return (
            // eslint-disable-next-line no-restricted-syntax -- the tab primitive itself
            <button key={t.id} ref={el => { refs.current[i] = el }} type="button" role="tab" id={`${idOf(t.id)}-tab`}
              aria-selected={on} aria-controls={`${idOf(t.id)}-panel`} tabIndex={on ? 0 : -1}
              onClick={() => select(t.id)} onKeyDown={e => onKeyDown(e, i)}
              // Stryker disable next-line StringLiteral: the class names only style the tab; the active tab is also marked by aria-selected, which the tests assert
              className={`px-4 py-2 text-sm border-b-2 ${on ? 'border-roundtable-gold text-roundtable-gold' : 'border-transparent text-gray-400 hover:text-white'}`}>
              {t.label}
            </button>
          )
        })}
      </div>
      <div role="tabpanel" id={`${idOf(selected)}-panel`} aria-labelledby={`${idOf(selected)}-tab`}>
        {children(selected)}
      </div>
    </div>
  )
}
