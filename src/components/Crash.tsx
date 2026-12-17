import type { FallbackProps } from 'react-error-boundary'

export default function Crash({ error, resetErrorBoundary }: FallbackProps) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    <div className="rounded-xl border border-red-900 bg-red-950/40 p-4 space-y-3">
      <p className="font-medium text-red-300">Something broke on this screen.</p>
      <pre className="text-xs text-red-400/80 whitespace-pre-wrap">{message}</pre>
      <div className="flex gap-2">
        <button onClick={resetErrorBoundary} className="rounded-lg bg-zinc-800 px-3 py-1 text-sm">
          Try again
        </button>
        <button onClick={() => location.reload()} className="rounded-lg px-3 py-1 text-sm text-zinc-400">
          Reload app
        </button>
      </div>
    </div>
  )
}