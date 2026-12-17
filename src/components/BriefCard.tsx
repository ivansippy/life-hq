import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Brief = {
  headline: string
  training: string
  priorities: { task: string; why: string }[]
  heads_up: string[]
  money: string
  closer: string
}

export default function BriefCard({ today }: { today: string }) {
  const [brief, setBrief] = useState<Brief | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase
      .from('briefs')
      .select('content')
      .eq('brief_date', today)
      .maybeSingle()
      .then(({ data }) => setBrief((data?.content as Brief) ?? null))
  }, [today])

  async function generate() {
    setBusy(true)
    setError('')
    const { data, error } = await supabase.functions.invoke<Brief>('daily-brief', { body: { today } })
    setBusy(false)
    if (error || !data) return setError(error?.message ?? 'Brief failed')
    setBrief(data)
  }

  const refresh = (
    <button onClick={generate} disabled={busy} className="text-xs text-zinc-500 hover:text-zinc-300 disabled:opacity-50">
      {busy ? 'Writing…' : brief ? 'Refresh' : 'Write my brief'}
    </button>
  )

  if (brief === undefined) {
    return <div className="rounded-xl border border-emerald-900/60 bg-emerald-950/20 p-4 text-sm text-zinc-500">Loading brief…</div>
  }

  return (
    <section className="rounded-xl border border-emerald-900/60 bg-emerald-950/20 p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm uppercase tracking-wide text-emerald-400/80">Morning brief</h2>
        {refresh}
      </div>

      {!brief ? (
        <p className="text-sm text-zinc-400">No brief yet today.</p>
      ) : (
        <>
          <p className="text-lg font-semibold">{brief.headline}</p>
          <p className="text-sm text-zinc-300">{brief.training}</p>

          {brief.priorities.length > 0 && (
            <ol className="space-y-1 text-sm list-decimal pl-5">
              {brief.priorities.map((p) => (
                <li key={p.task}>
                  <span className="font-medium">{p.task}</span>
                  <span className="text-zinc-400"> · {p.why}</span>
                </li>
              ))}
            </ol>
          )}

          {brief.heads_up.length > 0 && (
            <ul className="space-y-1 text-sm">
              {brief.heads_up.map((h) => (
                <li key={h} className="text-amber-300">{h}</li>
              ))}
            </ul>
          )}

          <p className="text-sm text-zinc-400">{brief.money}</p>
          <p className="text-sm text-zinc-500 italic">{brief.closer}</p>
        </>
      )}

      {error && <p className="text-sm text-red-400">{error}</p>}
    </section>
  )
}