import { useEffect, useRef, useState } from 'react'
import { DiffEditor, type DiffOnMount } from '@monaco-editor/react'
import type * as Monaco from 'monaco-editor'
import { KIND_STYLES } from '../kinds'
import type { ExplainResponse, Language } from '../types'

const DIFF_OPTIONS: Monaco.editor.IDiffEditorConstructionOptions = {
  readOnly: true,
  minimap: { enabled: false },
  renderSideBySide: true,
  automaticLayout: true,
  scrollBeyondLastLine: false,
  // Let the mouse wheel scroll the page when the diff can't scroll further
  scrollbar: { alwaysConsumeMouseWheel: false },
}

/**
 * Monaco's DiffEditor, with safe cleanup.
 * The wrapper library disposes the two text models *before* the diff editor on
 * unmount, and Monaco throws "TextModel got disposed before DiffEditorWidget
 * model got reset". So the library is told to keep the models, and we dispose
 * them ourselves right after the diff editor itself is gone (no memory leak).
 */
function CodeDiff({ original, modified, language }: { original: string; modified: string; language: Language }) {
  const modelsRef = useRef<Monaco.editor.ITextModel[]>([])

  const handleMount: DiffOnMount = (editor) => {
    const model = editor.getModel()
    if (model) modelsRef.current = [model.original, model.modified]
  }

  useEffect(
    () => () => {
      const models = modelsRef.current
      modelsRef.current = []
      // Runs after the library has disposed the diff editor in this same unmount
      setTimeout(() => models.forEach((m) => !m.isDisposed() && m.dispose()), 0)
    },
    []
  )

  return (
    <DiffEditor
      height="100%"
      language={language}
      original={original}
      modified={modified}
      keepCurrentOriginalModel
      keepCurrentModifiedModel
      onMount={handleMount}
      options={DIFF_OPTIONS}
    />
  )
}

type Tab = 'explanation' | 'parts' | 'complexity' | 'optimized'

interface Props {
  result: ExplainResponse
  originalCode: string
  /** False when the user edited the code after this result was made */
  upToDate: boolean
  activeIndex: number | null
  onSelectPart: (index: number) => void
  /** Scrolls the editor to a line (used by the per-function complexity rows) */
  onSelectLine: (line: number) => void
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'explanation', label: 'Explanation' },
  { id: 'parts', label: 'Key parts' },
  { id: 'complexity', label: 'Complexity' },
  { id: 'optimized', label: 'Optimized' },
]

/** The result area under the editor: four tabs. */
export function ResultTabs({ result, originalCode, upToDate, activeIndex, onSelectPart, onSelectLine }: Props) {
  const [tab, setTab] = useState<Tab>('explanation')
  const verifiedCount = result.highlights.filter((h) => h.verified).length
  const perFunction = result.functionComplexities ?? []

  // Size the diff to its content (about 20px per line), between 180px and 520px
  const diffLines = Math.max(originalCode.split('\n').length, result.optimized.code.split('\n').length)
  const diffHeight = Math.min(520, Math.max(180, diffLines * 20 + 24))

  return (
    <section className="flex shrink-0 flex-col rounded-xl border border-slate-200 bg-white">
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-slate-200 px-2 pt-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`whitespace-nowrap rounded-t-lg px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue-600 ${
              tab === t.id ? 'border-b-2 border-blue-600 text-blue-700' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
            {t.id === 'parts' && ` (${result.highlights.length})`}
          </button>
        ))}
      </div>

      {!upToDate && (
        <p className="mx-4 mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          The code was edited after this explanation. Click <b>Explain</b> again to update it.
        </p>
      )}

      <div className="p-4">
        {tab === 'explanation' && (
          <div>
            <p className="max-w-3xl text-[16px] leading-7 text-slate-800">{result.explanation}</p>
            <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-600">
              <span className="rounded-full bg-slate-100 px-3 py-1">Model: {result.meta.model}</span>
              {result.meta.astUsed && (
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-800">
                  {verifiedCount} of {result.highlights.length} parts verified by AST
                </span>
              )}
              {!result.meta.astUsed && (
                <span className="rounded-full bg-amber-50 px-3 py-1 text-amber-800">
                  Line numbers checked against the code (no Python AST)
                </span>
              )}
              {result.meta.droppedHighlights > 0 && (
                <span className="rounded-full bg-rose-50 px-3 py-1 text-rose-800">
                  {result.meta.droppedHighlights} incorrect AI part(s) removed
                </span>
              )}
              {result.meta.cached && <span className="rounded-full bg-blue-50 px-3 py-1 text-blue-800">From cache</span>}
            </div>
          </div>
        )}

        {tab === 'parts' && (
          <ul className="space-y-2">
            {result.highlights.length === 0 && <li className="text-sm text-slate-500">No key parts found.</li>}
            {result.highlights.map((h, i) => {
              const style = KIND_STYLES[h.kind]
              return (
                <li key={`${h.kind}-${h.startLine}-${i}`}>
                  <button
                    onClick={() => onSelectPart(i)}
                    disabled={!upToDate}
                    className={`w-full rounded-lg border p-3 text-left transition hover:border-blue-400 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-60 ${
                      activeIndex === i ? 'border-blue-500 bg-blue-50' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded px-2 py-0.5 text-xs font-semibold ${style.badge}`}>{style.label}</span>
                      {h.name && <code className="text-sm font-semibold text-slate-900">{h.name}</code>}
                      <span className="text-xs text-slate-500">
                        lines {h.startLine}–{h.endLine}
                      </span>
                      <span
                        className={`ml-auto text-xs ${h.verified ? 'text-emerald-700' : 'text-amber-700'}`}
                        title={h.verified ? 'Line numbers confirmed by the AST parser' : 'Line numbers from the AI, checked against the code text'}
                      >
                        {h.verified ? '✓ Verified by AST' : 'AI-estimated'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-700">{h.note}</p>
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        {tab === 'complexity' && (
          <div className="max-w-3xl">
            {perFunction.length > 0 && <h3 className="mb-2 text-sm font-semibold text-slate-800">Overall (most expensive part)</h3>}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-slate-50 p-4">
                <div className="text-xs text-slate-500">Time</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">{result.complexity.time}</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-4">
                <div className="text-xs text-slate-500">Extra space</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">{result.complexity.space}</div>
              </div>
            </div>
            <p className="mt-3 text-sm text-slate-700">{result.complexity.reason}</p>
            <p className="mt-2 text-xs text-slate-500">
              {result.complexity.determinable
                ? 'Estimated by the AI from the code. Treat it as a guide, not a proof.'
                : 'The AI could not determine complexity reliably from this code.'}
            </p>

            {perFunction.length > 0 && (
              <div className="mt-6">
                <h3 className="mb-2 text-sm font-semibold text-slate-800">Per function</h3>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Function</th>
                        <th className="px-3 py-2 font-medium">Lines</th>
                        <th className="px-3 py-2 font-medium">Time</th>
                        <th className="px-3 py-2 font-medium">Space</th>
                        <th className="px-3 py-2 font-medium">Why</th>
                      </tr>
                    </thead>
                    <tbody>
                      {perFunction.map((f) => (
                        <tr
                          key={`${f.name}-${f.startLine}`}
                          onClick={upToDate ? () => onSelectLine(f.startLine) : undefined}
                          className={`border-t border-slate-200 align-top ${upToDate ? 'cursor-pointer hover:bg-blue-50' : ''}`}
                          title={upToDate ? 'Show this function in the editor' : undefined}
                        >
                          <td className="px-3 py-2">
                            <code className="font-semibold text-slate-900">{f.name}</code>
                            <div className={`text-xs ${f.verified ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {f.verified ? '✓ Verified by AST' : 'AI-estimated'}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                            {f.startLine}–{f.endLine}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-900">{f.time}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-900">{f.space}</td>
                          <td className="px-3 py-2 text-slate-700">{f.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {result.meta.astUsed
                    ? 'Functions and lines come from the parser; the Big-O values are AI estimates using loop nesting and recursion facts from the parser.'
                    : 'Functions and lines are from the AI, checked against the code text (no Python parser).'}
                  {(result.meta.droppedFunctionComplexities ?? 0) > 0 &&
                    ` ${result.meta.droppedFunctionComplexities} AI entr${result.meta.droppedFunctionComplexities === 1 ? 'y' : 'ies'} for functions that don't exist were removed.`}
                </p>
              </div>
            )}
          </div>
        )}

        {tab === 'optimized' && (
          <div className="flex flex-col">
            <p className="mb-3 text-sm text-slate-700">
              {result.optimized.isImproved ? result.optimized.changes : 'No meaningful optimization: the code is already reasonable.'}
            </p>
            {result.optimized.isImproved && (
              <>
                <div className="mb-1 grid grid-cols-2 text-xs font-medium text-slate-500">
                  <span>Original</span>
                  <span>AI-suggested</span>
                </div>
                <div className="overflow-hidden rounded-lg border border-slate-200" style={{ height: diffHeight }}>
                  <CodeDiff language={result.language} original={originalCode} modified={result.optimized.code} />
                </div>
                <p className="mt-2 text-xs text-slate-500">The diff is computed by the editor, not written by the AI. The suggestion is not executed or tested.</p>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
