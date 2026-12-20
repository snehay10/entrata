import type { PartKind } from './types'

/**
 * One look per kind of code part. `badge` is for the Key parts list,
 * `line` is the CSS class Monaco adds to highlighted lines (see index.css).
 */
export const KIND_STYLES: Record<PartKind, { label: string; badge: string; line: string }> = {
  function: { label: 'Function', badge: 'bg-blue-100 text-blue-800', line: 'hl-function' },
  method: { label: 'Method', badge: 'bg-blue-100 text-blue-800', line: 'hl-function' },
  class: { label: 'Class', badge: 'bg-violet-100 text-violet-800', line: 'hl-class' },
  loop: { label: 'Loop', badge: 'bg-amber-100 text-amber-800', line: 'hl-loop' },
  condition: { label: 'Condition', badge: 'bg-emerald-100 text-emerald-800', line: 'hl-condition' },
  'error-handling': { label: 'Error handling', badge: 'bg-rose-100 text-rose-800', line: 'hl-error' },
  return: { label: 'Return', badge: 'bg-teal-100 text-teal-800', line: 'hl-return' },
  variable: { label: 'Variable', badge: 'bg-slate-200 text-slate-800', line: 'hl-other' },
  other: { label: 'Other', badge: 'bg-slate-200 text-slate-800', line: 'hl-other' },
}
