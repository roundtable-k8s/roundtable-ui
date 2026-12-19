import { ExternalLink } from 'lucide-react'
import { useConfig } from '../hooks/useConfig'
import { traceUrl } from '../lib/trace'

/** "View trace" link; renders nothing without a configured template or a trace ID. `size` sets the text size (default `sm`); `className` adds classes to the link. */
// Stryker disable next-line StringLiteral: two defaults. size = 'sm' is only compared with 'xs', so any other default renders the same text-sm class; className = '' only supplies extra class tokens, so a different default adds a CSS class to the link without changing its href, target or click behaviour
export function TraceLink({ traceId, size = 'sm', className = '', traceUrlTemplate }: {
  traceId?: string
  size?: 'sm' | 'xs'
  className?: string
  /** Viewer template to use instead of /api/config's (stories); when absent the configured one is used. */
  traceUrlTemplate?: string
}) {
  const config = useConfig()
  const href = traceUrl(traceUrlTemplate ?? config.traceUrlTemplate, traceId)
  if (!href) return null
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      // Stryker disable next-line MethodExpression: trim only removes a trailing space from the class attribute; the class tokens are the same
      className={`inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 ${size === 'xs' ? 'text-xs' : 'text-sm'} ${className}`.trim()}>
      View trace <ExternalLink className="w-3 h-3" />
    </a>
  )
}
