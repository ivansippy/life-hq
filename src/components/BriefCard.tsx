import { useEffect, useState } from 'react'
import { Camera, RotateCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import Card from './Card'
import { Button, ErrorText, Muted } from './ui'

type Brief = {
  headline: string
  training: string
  priorities: { task: string; why: string }[]
  heads_up: string[]
  money: string
  /** Added with the content planner; older briefs don't have it */
  content?: string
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

  const action =
    brief === undefined ? null : brief ? (
      <Button variant="ghost" size="sm" onClick={generate} disabled={busy} className="-my-1 -mr-2">
        <RotateCw className={`size-3.5 ${busy ? 'animate-spin' : ''}`} />
        {busy ? 'Writing…' : 'Refresh'}
      </Button>
    ) : null

  return (
    <Card title="Morning brief" action={action}>
      {brief === undefined ? (
        <Muted>Loading…</Muted>
      ) : !brief ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Muted>No brief yet today.</Muted>
          <Button size="sm" variant="primary" onClick={generate} disabled={busy}>
            {busy ? 'Writing…' : 'Write my brief'}
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <p className="text-lg leading-snug font-semibold text-zinc-50">{brief.headline}</p>
            <p className="text-sm leading-relaxed text-zinc-300">{brief.training}</p>
          </div>

          {brief.priorities.length > 0 && (
            <ol className="space-y-2">
              {brief.priorities.map((p, i) => (
                <li key={p.task} className="flex gap-3 text-sm">
                  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-zinc-800 text-xs text-zinc-400 tabular-nums">
                    {i + 1}
                  </span>
                  <span className="leading-relaxed">
                    <span className="block font-medium text-zinc-100">{p.task}</span>
                    <span className="block text-zinc-400">{p.why}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}

          {brief.heads_up.length > 0 && (
            <ul className="space-y-1.5">
              {brief.heads_up.map((h) => (
                <li key={h} className="flex gap-3 text-sm leading-relaxed text-zinc-300">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-amber-400" />
                  {h}
                </li>
              ))}
            </ul>
          )}

          {brief.content && (
            <p className="flex gap-3 text-sm leading-relaxed text-zinc-300">
              <Camera className="mt-0.5 size-4 shrink-0 text-zinc-500" />
              {brief.content}
            </p>
          )}

          <div className="space-y-1 border-t border-white/[0.06] pt-3 text-sm leading-relaxed">
            <p className="text-zinc-400">{brief.money}</p>
            <p className="text-zinc-500">{brief.closer}</p>
          </div>
        </div>
      )}

      {error && <ErrorText>{error}</ErrorText>}
    </Card>
  )
}
