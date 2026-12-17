import type { FallbackProps } from 'react-error-boundary'
import { Button } from './ui'

export default function Crash({ error, resetErrorBoundary }: FallbackProps) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    <div className="space-y-3 rounded-2xl border border-red-900/60 bg-red-950/30 p-5">
      <p className="font-medium text-red-300">Something broke on this screen.</p>
      <pre className="text-xs whitespace-pre-wrap text-red-400/80">{message}</pre>
      <div className="flex gap-2">
        <Button size="sm" onClick={resetErrorBoundary}>
          Try again
        </Button>
        <Button size="sm" variant="ghost" onClick={() => location.reload()}>
          Reload app
        </Button>
      </div>
    </div>
  )
}
