import { useEffect, useMemo, useRef } from 'react'
import Editor, { type OnMount } from '@monaco-editor/react'
import type * as Monaco from 'monaco-editor'
import { KIND_STYLES } from '../kinds'
import type { CodeIssue, Highlight, Language } from '../types'

interface Props {
  code: string
  language: Language
  onChange: (code: string) => void
  /** Parts to color in the editor; empty when there's no (up-to-date) result */
  highlights: Highlight[]
  /** Bugs to mark red/amber in the editor */
  issues: CodeIssue[]
  /** Index of the part the user clicked in the Key parts list */
  activeIndex: number | null
  /** Line to mark red after a syntax error */
  errorLine?: number
  /** Line to scroll to (changes each time the user clicks a problem) */
  focus?: { line: number; at: number } | null
}

const MARKER_OWNER = 'code-explainer'

/**
 * Monaco editor (the VS Code editor) with:
 * - colored line highlights from the explanation (hover shows the note)
 * - red/amber squiggly underlines on lines with problems (like VS Code)
 * - a red marker on the syntax-error line
 * - scroll-to when a key part or problem is clicked
 */
export function CodeEditor({ code, language, onChange, highlights, issues, activeIndex, errorLine, focus }: Props) {
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
  const monacoRef = useRef<typeof Monaco | null>(null)
  const decorationsRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null)

  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor
    monacoRef.current = monaco
    decorationsRef.current = editor.createDecorationsCollection([])
    applyDecorations()
  }

  // Rebuild colored lines and problem markers whenever their inputs change
  const applyDecorations = () => {
    const monaco = monacoRef.current
    const editor = editorRef.current
    const decorations = decorationsRef.current
    const model = editor?.getModel()
    if (!monaco || !decorations || !model) return
    const lineCount = model.getLineCount()
    const valid = (line: number) => line >= 1 && line <= lineCount

    const list: Monaco.editor.IModelDeltaDecoration[] = highlights
      .filter((h) => valid(h.startLine) && valid(h.endLine))
      .map((h, i) => {
        const style = KIND_STYLES[h.kind]
        return {
          range: new monaco.Range(h.startLine, 1, h.endLine, 1),
          options: {
            isWholeLine: true,
            className: `${style.line}${i === activeIndex ? ' hl-active' : ''}`,
            linesDecorationsClassName: `${style.line}-bar`,
            hoverMessage: {
              value: `**${style.label}${h.name ? ` \`${h.name}\`` : ''}** (lines ${h.startLine}–${h.endLine})\n\n${h.note}\n\n_${h.verified ? 'Verified by AST' : 'AI-estimated'}_`,
            },
          },
        }
      })

    for (const issue of issues.filter((i) => valid(i.line))) {
      const cls = issue.severity === 'error' ? 'hl-syntax-error' : 'hl-issue-warning'
      list.push({
        range: new monaco.Range(issue.line, 1, issue.line, 1),
        options: { isWholeLine: true, className: cls, linesDecorationsClassName: `${cls}-bar` },
      })
    }

    if (errorLine && valid(errorLine)) {
      list.push({
        range: new monaco.Range(errorLine, 1, errorLine, 1),
        options: { isWholeLine: true, className: 'hl-syntax-error', linesDecorationsClassName: 'hl-syntax-error-bar' },
      })
    }

    decorations.set(list)

    // Squiggly underlines + hover message, the same way VS Code shows problems
    monaco.editor.setModelMarkers(
      model,
      MARKER_OWNER,
      issues
        .filter((i) => valid(i.line))
        .map((i) => ({
          severity: i.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
          message: `${i.message} (${i.source === 'parser' ? 'verified by AST' : 'AI-detected'})`,
          startLineNumber: i.line,
          startColumn: model.getLineFirstNonWhitespaceColumn(i.line) || 1,
          endLineNumber: i.line,
          endColumn: model.getLineMaxColumn(i.line),
        }))
    )
  }

  useEffect(applyDecorations, [highlights, issues, activeIndex, errorLine])

  // Scroll to the part the user clicked
  useEffect(() => {
    const editor = editorRef.current
    if (activeIndex === null || !editor) return
    const h = highlights[activeIndex]
    if (!h) return
    editor.revealLinesInCenter(h.startLine, h.endLine)
  }, [activeIndex, highlights])

  // Scroll to a syntax error
  useEffect(() => {
    if (errorLine) editorRef.current?.revealLineInCenter(errorLine)
  }, [errorLine])

  // Scroll to a clicked problem and put the cursor there
  useEffect(() => {
    const editor = editorRef.current
    if (!focus || !editor) return
    editor.revealLineInCenter(focus.line)
    editor.setPosition({ lineNumber: focus.line, column: 1 })
    editor.focus()
  }, [focus])

  // Built once per language, not on every keystroke (Monaco re-applies options when they change)
  const options = useMemo<Monaco.editor.IStandaloneEditorConstructionOptions>(
    () => ({
      fontSize: 14,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      automaticLayout: true,
      tabSize: language === 'python' ? 4 : 2,
      padding: { top: 12 },
      lineDecorationsWidth: 12,
      // Let the mouse wheel scroll the page when the editor can't scroll further
      scrollbar: { alwaysConsumeMouseWheel: false },
    }),
    [language]
  )

  return (
    <Editor
      height="100%"
      language={language}
      value={code}
      onChange={(value) => onChange(value ?? '')}
      onMount={handleMount}
      theme="vs"
      options={options}
      loading={<div className="p-4 text-sm text-slate-500">Loading editor…</div>}
    />
  )
}
