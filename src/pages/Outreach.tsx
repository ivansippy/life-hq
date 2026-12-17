import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useToday } from '../lib/useToday'
import LeadCard, { type Lead } from '../components/LeadCard'

const TRACKS = [
  { key: 'client', label: 'Clients' },
  { key: 'job', label: 'Jobs' },
  { key: 'sponsor', label: 'Sponsors' },
] as const

function Group({ title, leads, onChange, hint }: { title: string; leads: Lead[]; onChange: () => void; hint?: string }) {
  if (leads.length === 0) return null
  return (
    <section className="space-y-2">
      <h2 className="text-sm uppercase tracking-wide text-zinc-500">
        {title} <span className="text-zinc-600">· {leads.length}</span>
      </h2>
      {hint && <p className="text-xs text-zinc-600">{hint}</p>}
      {leads.map((l) => <LeadCard key={l.id} lead={l} onChange={onChange} />)}
    </section>
  )
}

export default function Outreach() {
  const today = useToday()
  const [track, setTrack] = useState<Lead['track']>('client')
  const [leads, setLeads] = useState<Lead[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [showClosed, setShowClosed] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('leads')
      .select('*')
      .eq('track', track)
      .order('created_at', { ascending: false })
    if (error) setMsg(error.message)
    else setLeads(data as Lead[])
  }, [track])

  useEffect(() => { load() }, [load])

  async function findNew() {
    setBusy(true)
    setMsg('Claude is researching. This takes about a minute…')
    const { data, error } = await supabase.functions.invoke<{ found: number; saved: number }>(
      'outreach-research',
      { body: { track, today } },
    )
    setBusy(false)
    setMsg(error || !data ? error?.message ?? 'Research failed' : `Found ${data.found}, added ${data.saved} new`)
    load()
  }

  const followUps = leads.filter((l) => l.status === 'sent' && l.follow_up_on && l.follow_up_on <= today)
  const toReview = leads.filter((l) => l.status === 'drafted' || l.status === 'new')
  const waiting = leads.filter((l) => l.status === 'sent' && !(l.follow_up_on && l.follow_up_on <= today))
  const replied = leads.filter((l) => l.status === 'replied')
  const closed = leads.filter((l) => l.status === 'won' || l.status === 'passed')
  const won = closed.filter((l) => l.status === 'won').length

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">Outreach</h1>
        <span className="text-sm text-zinc-500">
          {waiting.length + followUps.length} out · {replied.length} talking · {won} won
        </span>
      </div>

      <div className="flex gap-2">
        {TRACKS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTrack(t.key)}
            className={`rounded-lg px-3 py-1.5 text-sm ${
              track === t.key ? 'bg-zinc-100 text-zinc-950' : 'bg-zinc-900 text-zinc-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button onClick={findNew} disabled={busy} className="rounded-lg bg-zinc-800 px-3 py-1.5 text-sm disabled:opacity-50">
          {busy ? 'Researching…' : 'Find new leads'}
        </button>
        {msg && <span className="text-sm text-zinc-400">{msg}</span>}
      </div>

      <Group title="Follow up" leads={followUps} onChange={load} hint="A short nudge works. Copy, tweak, send, then tap Followed up." />
      <Group title="To review" leads={toReview} onChange={load} />
      <Group title="Talking" leads={replied} onChange={load} />
      <Group title="Waiting on reply" leads={waiting} onChange={load} />

      {toReview.length + followUps.length + replied.length + waiting.length === 0 && (
        <p className="text-sm text-zinc-500">Nothing in the pipeline. New leads arrive Monday and Thursday mornings.</p>
      )}

      {closed.length > 0 && (
        <div>
          <button onClick={() => setShowClosed((s) => !s)} className="text-sm text-zinc-500">
            {showClosed ? 'Hide' : 'Show'} closed ({closed.length})
          </button>
          {showClosed && (
            <div className="mt-3">
              <Group title="Closed" leads={closed} onChange={load} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}