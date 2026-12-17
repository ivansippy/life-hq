import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { addDays, shortDate } from '../lib/dates'
import { useToday } from '../lib/useToday'

export type Lead = {
  id: string
  track: 'client' | 'job' | 'sponsor'
  name: string
  contact_name: string | null
  contact_email: string | null
  contact_channel: string | null
  url: string | null
  why: string | null
  source_urls: string[]
  draft_subject: string | null
  draft_body: string | null
  status: 'new' | 'drafted' | 'sent' | 'replied' | 'won' | 'passed'
  follow_up_on: string | null
  notes: string | null
}

const FOLLOW_UP_DAYS = 5

const STATUS_STYLE: Record<Lead['status'], string> = {
  new: 'bg-zinc-800 text-zinc-300',
  drafted: 'bg-zinc-800 text-zinc-300',
  sent: 'bg-sky-500/20 text-sky-300',
  replied: 'bg-amber-500/20 text-amber-300',
  won: 'bg-emerald-500/20 text-emerald-300',
  passed: 'bg-zinc-800 text-zinc-500',
}

const input = 'w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-sm'
const btn = 'rounded-lg bg-zinc-800 px-3 py-1.5 text-sm hover:bg-zinc-700'

export default function LeadCard({ lead, onChange }: { lead: Lead; onChange: () => void }) {
  const today = useToday()
  const [subject, setSubject] = useState(lead.draft_subject ?? '')
  const [body, setBody] = useState(lead.draft_body ?? '')
  const [open, setOpen] = useState(lead.status === 'drafted' || lead.status === 'new')
  const [msg, setMsg] = useState('')

  // "Dirty" = edited but not saved yet
  const dirty = subject !== (lead.draft_subject ?? '') || body !== (lead.draft_body ?? '')
  const followUpDue = lead.status === 'sent' && !!lead.follow_up_on && lead.follow_up_on <= today

  async function update(patch: Partial<Lead>) {
    const { error } = await supabase
      .from('leads')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', lead.id)
    if (error) setMsg(error.message)
    else onChange()
  }

  async function copy() {
    await navigator.clipboard.writeText(subject ? `${subject}\n\n${body}` : body)
    setMsg('Copied')
    setTimeout(() => setMsg(''), 1500)
  }

  const saveDraft = () => update({ draft_subject: subject, draft_body: body })

  // Saves any edits too, so what you sent is what's on record
  const markSent = () =>
    update({
      status: 'sent',
      follow_up_on: addDays(today, FOLLOW_UP_DAYS),
      draft_subject: subject,
      draft_body: body,
    })

  async function won() {
    if (lead.track === 'client' && confirm(`Add ${lead.name} as a client?`)) {
      await supabase.from('clients').insert({ name: lead.name, email: lead.contact_email, status: 'active' })
    }
    if (lead.track === 'sponsor' && confirm(`Add ${lead.name} as a sponsor?`)) {
      await supabase.from('sponsors').insert({ name: lead.name, support_type: 'product' })
    }
    update({ status: 'won', follow_up_on: null })
  }

  const mailto = lead.contact_email
    ? `mailto:${lead.contact_email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    : null

  return (
    <section className={`rounded-xl bg-zinc-900 p-4 space-y-3 ${followUpDue ? 'ring-1 ring-amber-500/40' : ''}`}>
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold truncate">{lead.name}</h3>
            <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[lead.status]}`}>{lead.status}</span>
          </div>
          <p className="text-sm text-zinc-400 truncate">
            {[lead.contact_name, lead.contact_email ?? lead.contact_channel].filter(Boolean).join(' · ') || 'No contact found'}
          </p>
          {lead.status === 'sent' && lead.follow_up_on && (
            <p className={`text-xs ${followUpDue ? 'text-amber-400' : 'text-zinc-500'}`}>
              {followUpDue ? 'Follow up today' : `Follow up ${shortDate(lead.follow_up_on)}`}
            </p>
          )}
        </div>
        <button onClick={() => setOpen((o) => !o)} className="text-xs text-zinc-500">
          {open ? 'Hide' : 'Open'}
        </button>
      </div>

      {open && (
        <>
          {lead.why && (
            <p className="text-sm text-zinc-300">
              <span className="text-zinc-500">Why: </span>{lead.why}
            </p>
          )}

          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {lead.url && (
              <a href={lead.url} target="_blank" rel="noreferrer" className="text-emerald-400 underline">
                Website / contact
              </a>
            )}
            {lead.source_urls.map((u, i) => (
              <a key={u} href={u} target="_blank" rel="noreferrer" className="text-zinc-500 underline">
                Source {i + 1}
              </a>
            ))}
          </div>

          {lead.track !== 'sponsor' || lead.contact_channel === 'email' ? (
            <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className={input} />
          ) : null}
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} className={input} />

          <div className="flex flex-wrap gap-2">
            {(lead.status === 'drafted' || lead.status === 'new') && (
              <>
                {dirty && <button onClick={saveDraft} className={btn}>Save</button>}
                <button onClick={copy} className={btn}>Copy</button>
                {mailto && <a href={mailto} className={btn}>Open in email</a>}
                <button onClick={markSent} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-sm font-medium text-zinc-950">
                  Mark sent
                </button>
                <button onClick={() => update({ status: 'passed' })} className="px-2 text-sm text-zinc-500">Pass</button>
              </>
            )}
            {lead.status === 'sent' && (
              <>
                <button onClick={copy} className={btn}>Copy</button>
                <button onClick={() => update({ follow_up_on: addDays(today, 7) })} className={btn}>Followed up</button>
                <button onClick={() => update({ status: 'replied', follow_up_on: null })} className={btn}>They replied</button>
                <button onClick={() => update({ status: 'passed', follow_up_on: null })} className="px-2 text-sm text-zinc-500">Pass</button>
              </>
            )}
            {lead.status === 'replied' && (
              <>
                <button onClick={won} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-sm font-medium text-zinc-950">Won</button>
                <button onClick={() => update({ status: 'passed' })} className="px-2 text-sm text-zinc-500">Didn't work out</button>
              </>
            )}
            {(lead.status === 'won' || lead.status === 'passed') && (
              <button onClick={() => update({ status: 'drafted' })} className="px-2 text-sm text-zinc-500">Reopen</button>
            )}
          </div>
        </>
      )}
      {msg && <p className="text-xs text-zinc-400">{msg}</p>}
    </section>
  )
}