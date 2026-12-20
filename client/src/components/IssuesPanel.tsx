import type { CodeIssue } from '../types'

interface Props {
  issues: CodeIssue[]
  onSelectLine: (line: number) => void
}

/** Red/amber box listing bugs found in the code (runtime errors, likely wrong results). */
export function IssuesPanel({ issues, onSelectLine }: Props) {
  if (issues.length === 0) return null
  const errors = issues.filter((i) => i.severity === 'error').length
  const hasErrors = errors > 0

  return (
    <section
      role="alert"
      className={`shrink-0 rounded-xl border px-4 py-3 ${
        hasErrors ? 'border-rose-300 bg-rose-50 text-rose-900' : 'border-amber-300 bg-amber-50 text-amber-900'
      }`}
    >
      <h2 className="text-sm font-bold">
        {hasErrors
          ? `Problems found: ${errors} error${errors > 1 ? 's' : ''}${issues.length > errors ? `, ${issues.length - errors} warning(s)` : ''}`
          : `Possible problems: ${issues.length} warning${issues.length > 1 ? 's' : ''}`}
      </h2>
      <ul className="mt-2 space-y-1">
        {issues.map((issue, i) => (
          <li key={`${issue.line}-${i}`}>
            <button
              onClick={() => onSelectLine(issue.line)}
              className="flex w-full flex-wrap items-baseline gap-x-2 rounded px-1 py-0.5 text-left text-sm hover:bg-white/60 focus-visible:outline-2 focus-visible:outline-rose-600"
            >
              <span className={`font-semibold ${issue.severity === 'error' ? 'text-rose-700' : 'text-amber-700'}`}>
                {issue.severity === 'error' ? 'Error' : 'Warning'} · line {issue.line}
              </span>
              <span className="min-w-0 flex-1">{issue.message}</span>
              <span className="text-xs opacity-70">{issue.source === 'parser' ? '✓ Verified by AST' : 'AI-detected'}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
