import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

/**
 * Catches errors thrown while React draws the page. Instead of a blank or
 * frozen screen, the user sees the error in red with a way to recover.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI crashed:', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <div role="alert" className="m-6 rounded-xl border border-rose-300 bg-rose-50 p-6 text-rose-900">
        <h2 className="text-lg font-bold">Something went wrong on this page</h2>
        <p className="mt-2 font-mono text-sm break-words">{this.state.error.message}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={() => this.setState({ error: null })}
            className="min-h-10 rounded-lg bg-rose-600 px-4 font-medium text-white hover:bg-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600"
          >
            Try again
          </button>
          <button
            onClick={() => window.location.reload()}
            className="min-h-10 rounded-lg border border-rose-300 bg-white px-4 font-medium text-rose-800 hover:bg-rose-100"
          >
            Reload page
          </button>
        </div>
        <p className="mt-3 text-xs text-rose-700">Your snippet history is saved and will still be there after reloading.</p>
      </div>
    )
  }
}
