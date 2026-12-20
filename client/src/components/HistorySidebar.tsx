import type { Snippet } from '../types'

interface Props {
  items: Snippet[]
  activeId: string | null
  onSelect: (snippet: Snippet) => void
  onRemove: (id: string) => void
  onNew: () => void
  onClear: () => void
}

function timeAgo(ms: number): string {
  const mins = Math.round((Date.now() - ms) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} h ago`
  return new Date(ms).toLocaleDateString()
}

/** Left column: every explained snippet; click one to view it again (no new AI call). */
export function HistorySidebar({ items, activeId, onSelect, onRemove, onNew, onClear }: Props) {
  return (
    <aside className="flex min-h-0 flex-col border-slate-200 bg-white md:w-72 md:border-r">
      <div className="flex items-center justify-between gap-2 p-3">
        <h2 className="text-sm font-semibold text-slate-700">History</h2>
        <button
          onClick={onNew}
          className="min-h-9 rounded-lg bg-blue-600 px-3 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          + New snippet
        </button>
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 max-md:flex max-md:gap-2 max-md:overflow-x-auto">
        {items.length === 0 && (
          <li className="px-2 py-4 text-sm text-slate-500">Explained snippets will appear here.</li>
        )}
        {items.map((s) => (
          <li key={s.id} className="group relative max-md:min-w-48">
            <button
              onClick={() => onSelect(s)}
              className={`w-full rounded-lg px-3 py-2 pr-8 text-left focus-visible:outline-2 focus-visible:outline-blue-600 ${
                s.id === activeId ? 'bg-blue-50 ring-1 ring-blue-300' : 'hover:bg-slate-50'
              }`}
            >
              <div className="truncate text-sm font-medium text-slate-900">{s.title}</div>
              <div className="text-xs text-slate-500">
                {s.language === 'javascript' ? 'JavaScript' : 'Python'} · {timeAgo(s.createdAt)}
              </div>
            </button>
            <button
              onClick={() => onRemove(s.id)}
              aria-label={`Delete ${s.title}`}
              className="absolute right-1 top-1/2 -translate-y-1/2 rounded px-2 text-slate-400 opacity-0 hover:text-rose-600 focus-visible:opacity-100 group-hover:opacity-100"
            >
              ×
            </button>
          </li>
        ))}
      </ul>

      {items.length > 0 && (
        <button onClick={onClear} className="m-2 rounded-lg py-2 text-xs text-slate-500 hover:bg-slate-50 hover:text-rose-600 max-md:hidden">
          Clear history
        </button>
      )}
    </aside>
  )
}
