import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, explainCode } from './api'
import { CodeEditor } from './components/CodeEditor'
import { HistorySidebar } from './components/HistorySidebar'
import { IssuesPanel } from './components/IssuesPanel'
import { ResultTabs } from './components/ResultTabs'
import { useHistory } from './hooks/useHistory'
import { usePageErrors } from './hooks/usePageErrors'
import { SAMPLES } from './samples'
import type { CodeIssue, ExplainResponse, Highlight, Language, Snippet } from './types'

// Stable empty lists, so the editor doesn't redraw on every render
const NO_HIGHLIGHTS: Highlight[] = []
const NO_ISSUES: CodeIssue[] = []

/** Short title for the history list: first function/class name, else the first line. */
function makeTitle(code: string, result: ExplainResponse): string {
  const named = result.highlights.find((h) => h.name && ['function', 'class', 'method'].includes(h.kind))
  if (named) return `${named.name}()`
  const firstLine = code.split('\n').find((l) => l.trim())?.trim() ?? 'Snippet'
  return firstLine.length > 32 ? `${firstLine.slice(0, 32)}…` : firstLine
}

export default function App() {
  const history = useHistory()
  const pageErrors = usePageErrors()

  const [language, setLanguage] = useState<Language>(SAMPLES[0].language)
  const [code, setCode] = useState(SAMPLES[0].code)
  const [result, setResult] = useState<ExplainResponse | null>(null)
  const [resultCode, setResultCode] = useState('') // the code `result` describes
  const [activeId, setActiveId] = useState<string | null>(null)
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<{ message: string; line?: number; languageWarning?: string | null } | null>(null)
  const [focus, setFocus] = useState<{ line: number; at: number } | null>(null)

  // The result only matches the editor if neither the code nor the language changed
  const upToDate = result !== null && code === resultCode && language === result.language
  const issues = upToDate && result?.issues ? result.issues : NO_ISSUES
  const languageWarning = error?.languageWarning ?? (upToDate ? result?.languageWarning : null) ?? null
  const otherLanguage: Language = language === 'javascript' ? 'python' : 'javascript'

  // The request in flight, so it can be cancelled
  const requestRef = useRef<AbortController | null>(null)
  const { add: addToHistory } = history

  const explain = useCallback(async () => {
    if (!code.trim() || loading) return
    const controller = new AbortController()
    requestRef.current = controller
    setLoading(true)
    setError(null)
    setActiveIndex(null)
    try {
      const res = await explainCode(code, language, controller.signal)
      const snippet: Snippet = {
        id: crypto.randomUUID(),
        title: makeTitle(code, res),
        language,
        code,
        result: res,
        createdAt: Date.now(),
      }
      addToHistory(snippet)
      setResult(res)
      setResultCode(code)
      setActiveId(snippet.id)
    } catch (err) {
      const e = err instanceof ApiError ? err : new ApiError('Something went wrong.', 0)
      if (!e.cancelled) setError({ message: e.message, line: e.line, languageWarning: e.languageWarning })
    } finally {
      if (requestRef.current === controller) requestRef.current = null
      setLoading(false)
    }
  }, [code, language, loading, addToHistory])

  const cancelRequest = () => requestRef.current?.abort()

  // Ctrl/Cmd + Enter = Explain. The listener is added once and always calls
  // the latest `explain` through a ref (explain changes on every keystroke).
  const explainRef = useRef(explain)
  useEffect(() => {
    explainRef.current = explain
  }, [explain])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault()
        explainRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Cancel a request still running when the page closes
  useEffect(() => () => requestRef.current?.abort(), [])

  const openSnippet = (s: Snippet) => {
    cancelRequest()
    setLanguage(s.language)
    setCode(s.code)
    setResult(s.result)
    setResultCode(s.code)
    setActiveId(s.id)
    setActiveIndex(null)
    setError(null)
  }

  const newSnippet = () => {
    cancelRequest()
    setCode('')
    setResult(null)
    setResultCode('')
    setActiveId(null)
    setActiveIndex(null)
    setError(null)
  }

  const loadSample = (index: number) => {
    const sample = SAMPLES[index]
    if (!sample) return
    newSnippet()
    setLanguage(sample.language)
    setCode(sample.code)
  }

  const removeSnippet = (id: string) => {
    history.remove(id)
    if (id === activeId) setActiveId(null)
  }

  const clearHistory = () => {
    history.clear()
    setActiveId(null)
  }

  return (
    <div className="flex h-full flex-col bg-slate-100 text-slate-900">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-slate-900 px-4 py-3 text-white sm:px-6">
        <h1 className="text-xl font-bold">AI Code Explainer</h1>
        <p className="text-sm text-slate-300">Paste JavaScript or Python, get a plain-English explanation.</p>
      </header>

      {/* Unexpected page errors, shown in red instead of only in the console */}
      {pageErrors.errors.map((e) => (
        <div
          key={e.id}
          role="alert"
          className="flex items-start justify-between gap-3 border-b border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-800 sm:px-6"
        >
          <span className="break-words">
            <b>Page error:</b> {e.message}
          </span>
          <button onClick={() => pageErrors.dismiss(e.id)} aria-label="Dismiss error" className="text-rose-500 hover:text-rose-800">
            ×
          </button>
        </div>
      ))}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <HistorySidebar
          items={history.items}
          activeId={activeId}
          onSelect={openSnippet}
          onRemove={removeSnippet}
          onNew={newSnippet}
          onClear={clearHistory}
        />

        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:p-4">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="language" className="text-sm font-medium text-slate-700">
              Language
            </label>
            <select
              id="language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-base focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <option value="javascript">JavaScript</option>
              <option value="python">Python</option>
            </select>

            <select
              id="sample"
              aria-label="Try an example"
              value=""
              onChange={(e) => loadSample(Number(e.target.value))}
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <option value="" disabled>
                Try an example…
              </option>
              {SAMPLES.map((s, i) => (
                <option key={s.label} value={i}>
                  {s.label}
                </option>
              ))}
            </select>

            <button
              onClick={newSnippet}
              disabled={!code && !result && !error}
              className="ml-auto min-h-10 rounded-lg border border-slate-300 bg-white px-4 font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
              title="Clear the editor and results"
            >
              Clear
            </button>
            {loading && (
              <button
                onClick={cancelRequest}
                className="min-h-10 rounded-lg border border-slate-300 bg-white px-4 font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                Cancel
              </button>
            )}
            <button
              onClick={explain}
              disabled={loading || !code.trim()}
              className="min-h-10 rounded-lg bg-blue-600 px-5 font-semibold text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:bg-slate-400"
              title="Ctrl + Enter"
            >
              {loading ? 'Analyzing…' : 'Explain ▶'}
            </button>
          </div>

          {error && (
            <div role="alert" className="flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <span>{error.message}</span>
              <button onClick={() => setError(null)} aria-label="Dismiss error" className="text-rose-500 hover:text-rose-800">
                ×
              </button>
            </div>
          )}

          {languageWarning && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900"
            >
              <span className="min-w-0 flex-1">{languageWarning}</span>
              <button
                onClick={() => {
                  setLanguage(otherLanguage)
                  setError(null)
                }}
                className="min-h-9 rounded-lg bg-amber-600 px-3 font-medium text-white hover:bg-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600"
              >
                Switch to {otherLanguage === 'python' ? 'Python' : 'JavaScript'}
              </button>
            </div>
          )}

          {/* Editor */}
          <div className="h-[42vh] min-h-[220px] shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <CodeEditor
              code={code}
              language={language}
              onChange={(value) => {
                setCode(value)
                if (error?.line) setError(null)
              }}
              highlights={upToDate && result ? result.highlights : NO_HIGHLIGHTS}
              issues={issues}
              activeIndex={upToDate ? activeIndex : null}
              errorLine={error?.line}
              focus={focus}
            />
          </div>

          {/* Results */}
          {loading && (
            <div className="flex-1 animate-pulse space-y-3 rounded-xl border border-slate-200 bg-white p-4 motion-reduce:animate-none">
              <div className="h-4 w-1/3 rounded bg-slate-200" />
              <div className="h-4 w-full rounded bg-slate-200" />
              <div className="h-4 w-5/6 rounded bg-slate-200" />
              <div className="h-4 w-2/3 rounded bg-slate-200" />
            </div>
          )}

          {!loading && result && (
            <IssuesPanel issues={issues} onSelectLine={(line) => setFocus({ line, at: Date.now() })} />
          )}

          {!loading && result && (
            <ResultTabs
              key={activeId ?? 'result'}
              result={result}
              originalCode={resultCode}
              upToDate={upToDate}
              activeIndex={activeIndex}
              onSelectPart={setActiveIndex}
              onSelectLine={(line) => setFocus({ line, at: Date.now() })}
            />
          )}

          {!loading && !result && (
            <div className="flex-1 rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
              <p className="font-medium text-slate-800">How it works</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>Paste code or pick an example, and choose the language.</li>
                <li>Click <b>Explain</b> (or press Ctrl + Enter).</li>
                <li>Read the explanation; key parts are highlighted in the editor. Hover them for notes.</li>
                <li>Check the Complexity and Optimized tabs. Every snippet is saved in History.</li>
              </ol>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
