import { useCallback, useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { supabase } from '../lib/supabase'
import { useToday } from '../lib/useToday'
import LeadCard, { type Lead } from '../components/LeadCard'
import { Button, Muted, PageHeader, SectionTitle, Segmented } from '../components/ui'

const TRACKS = [
  { value: 'client', label: 'Clients' },
  { value: 'job', label: 'Jobs' },
  { value: 'sponsor', label: 'Sponsors' },
] as const

function Group({ title, leads, onChange, hint }: { title: string; leads: Lead[]; onChange: () => void; hint?: string }) {
  if (leads.length === 0) return null
  return (
    <section className="space-y-3">
      <div className="space-y-0.5">
        <SectionTitle aside={<span className="text-xs text-zinc-500 tabular-nums">{leads.length}</span>}>{title}</SectionTitle>
        {hint && <p className="text-xs text-zinc-500">{hint}</p>}
      </div>
      {leads.map((l) => <LeadCard key={l.id} lead={l} onChange={onChange} />)}
    </section>
  )
}

export default function Outreach() {
  const today = useToday()
  // ?track=sponsor (from a Calendar link) opens that tab
  const [params] = useSearchParams()
  const initial = params.get('track')
  const [track, setTrack] = useState<Lead['track']>(
    initial === 'job' || initial === 'sponsor' ? initial : 'client',
  )
  const [leads, setLeads] = useState<Lead[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [showClosed, setShowClosed] = useState(false)

  // Fetch only returns data; apply puts it in state
  const fetchData = useCallback(
    () => supabase.from('leads').select('*').eq('track', track).order('created_at', { ascending: false }),
    [track],
  )
  const apply = useCallback(({ data, error }: Awaited<ReturnType<typeof fetchData>>) => {
    if (error) setMsg(error.message)
    else setLeads(data as Lead[])
  }, [])
  const load = () => fetchData().then(apply)

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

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
      <PageHeader
        title="Outreach"
        subtitle={`${waiting.length + followUps.length} out, ${replied.length} talking, ${won} won`}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented options={TRACKS} value={track} onChange={setTrack} />
        <Button size="sm" onClick={findNew} disabled={busy}>
          <Search className="size-4" />
          {busy ? 'Researching…' : 'Find new leads'}
        </Button>
      </div>
      {msg && <p className="-mt-3 text-sm text-zinc-400">{msg}</p>}

      <Group title="Follow up" leads={followUps} onChange={load} hint="A short nudge works. Copy, tweak, send, then tap Followed up." />
      <Group title="To review" leads={toReview} onChange={load} />
      <Group title="Talking" leads={replied} onChange={load} />
      <Group title="Waiting on reply" leads={waiting} onChange={load} />

      {toReview.length + followUps.length + replied.length + waiting.length === 0 && (
        <Muted>Nothing in the pipeline. New leads arrive Monday and Thursday mornings.</Muted>
      )}

      {closed.length > 0 && (
        <div className="space-y-3">
          <Button variant="ghost" size="sm" onClick={() => setShowClosed((s) => !s)} className="-ml-3">
            {showClosed ? 'Hide' : 'Show'} closed ({closed.length})
          </Button>
          {showClosed && <Group title="Closed" leads={closed} onChange={load} />}
        </div>
      )}
    </div>
  )
}
