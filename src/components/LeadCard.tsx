import { useState } from 'react'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { addDays, shortDate } from '../lib/dates'
import { useToday } from '../lib/useToday'
import { buttonClass, cx, surface, type Tone } from '../lib/styles'
import { Badge, Button, Input, Textarea } from './ui'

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

export const FOLLOW_UP_DAYS = 5

const STATUS_TONE: Record<Lead['status'], Tone> = {
  new: 'neutral',
  drafted: 'neutral',
  sent: 'blue',
  replied: 'amber',
  won: 'green',
  passed: 'muted',
}
const STATUS_LABEL: Record<Lead['status'], string> = {
  new: 'New',
  drafted: 'Drafted',
  sent: 'Sent',
  replied: 'Replied',
  won: 'Won',
  passed: 'Passed',
}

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
    <section className={cx(surface, 'overflow-hidden', followUpDue && 'border-amber-500/30')}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-start gap-3 p-4 text-left hover:bg-white/[0.02] sm:px-5"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2">
            <h3 className="truncate font-semibold text-zinc-50">{lead.name}</h3>
            <Badge tone={STATUS_TONE[lead.status]}>{STATUS_LABEL[lead.status]}</Badge>
          </div>
          <p className="truncate text-sm text-zinc-400">
            {[lead.contact_name, lead.contact_email ?? lead.contact_channel].filter(Boolean).join(', ') || 'No contact found'}
          </p>
          {lead.status === 'sent' && lead.follow_up_on && (
            <p className={cx('text-xs', followUpDue ? 'text-amber-400' : 'text-zinc-500')}>
              {followUpDue ? 'Follow up today' : `Follow up ${shortDate(lead.follow_up_on)}`}
            </p>
          )}
        </div>
        <ChevronDown className={cx('mt-1 size-4 shrink-0 text-zinc-600 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="space-y-3 px-4 pb-4 sm:px-5">
          {lead.why && <p className="text-sm leading-relaxed text-zinc-300">{lead.why}</p>}

          {(lead.url || lead.source_urls.length > 0) && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {lead.url && (
                <a href={lead.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-zinc-200 hover:text-white">
                  Website
                  <ExternalLink className="size-3" />
                </a>
              )}
              {lead.source_urls.map((u, i) => (
                <a key={u} href={u} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-300">
                  Source {i + 1}
                  <ExternalLink className="size-3" />
                </a>
              ))}
            </div>
          )}

          {lead.track !== 'sponsor' || lead.contact_channel === 'email' ? (
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className="w-full" />
          ) : null}
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} className="w-full" />

          <div className="flex flex-wrap items-center gap-2">
            {(lead.status === 'drafted' || lead.status === 'new') && (
              <>
                <Button size="sm" variant="primary" onClick={markSent}>Mark sent</Button>
                {mailto && <a href={mailto} className={buttonClass('secondary', 'sm')}>Open in email</a>}
                <Button size="sm" onClick={copy}>Copy</Button>
                {dirty && <Button size="sm" onClick={saveDraft}>Save</Button>}
                <Button size="sm" variant="ghost" onClick={() => update({ status: 'passed' })}>Pass</Button>
              </>
            )}
            {lead.status === 'sent' && (
              <>
                <Button size="sm" onClick={() => update({ status: 'replied', follow_up_on: null })}>They replied</Button>
                <Button size="sm" onClick={() => update({ follow_up_on: addDays(today, 7) })}>Followed up</Button>
                <Button size="sm" onClick={copy}>Copy</Button>
                <Button size="sm" variant="ghost" onClick={() => update({ status: 'passed', follow_up_on: null })}>Pass</Button>
              </>
            )}
            {lead.status === 'replied' && (
              <>
                <Button size="sm" variant="primary" onClick={won}>Won</Button>
                <Button size="sm" variant="ghost" onClick={() => update({ status: 'passed' })}>Didn't work out</Button>
              </>
            )}
            {(lead.status === 'won' || lead.status === 'passed') && (
              <Button size="sm" variant="ghost" onClick={() => update({ status: 'drafted' })}>Reopen</Button>
            )}
            {msg && <span className="text-xs text-zinc-400">{msg}</span>}
          </div>
        </div>
      )}
    </section>
  )
}
