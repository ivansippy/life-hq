import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { addDays, shortDate } from '../lib/dates'
import { useToday } from '../lib/useToday'
import { buttonClass, cx, surface, type Tone } from '../lib/styles'
import { Badge, Button, ErrorText, Field, Input, Textarea } from './ui'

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
  const [converting, setConverting] = useState(false)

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
    // Client leads get the convert form, which links the new client back to this lead
    if (lead.track === 'client') return setConverting(true)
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
            {lead.status === 'replied' && !converting && (
              <>
                <Button size="sm" variant="primary" onClick={won}>Won</Button>
                <Button size="sm" variant="ghost" onClick={() => update({ status: 'passed' })}>Didn't work out</Button>
              </>
            )}
            {lead.status === 'won' && lead.track === 'client' && (
              <Button size="sm" onClick={() => setConverting(true)}>Open client</Button>
            )}
            {(lead.status === 'won' || lead.status === 'passed') && (
              <Button size="sm" variant="ghost" onClick={() => update({ status: 'drafted' })}>Reopen</Button>
            )}
            {msg && <span className="text-xs text-zinc-400">{msg}</span>}
          </div>
          {converting && <ConvertForm lead={lead} onCancel={() => setConverting(false)} />}
        </div>
      )}
    </section>
  )
}

/**
 * Turn a won client lead into a client. The database function does it in one step:
 * creates the client (or links one with the same name), copies the contact details,
 * keeps the link to this lead, and marks the lead won. Running it again just opens the client.
 */
function ConvertForm({ lead, onCancel }: { lead: Lead; onCancel: () => void }) {
  const navigate = useNavigate()
  const [name, setName] = useState(lead.name)
  const [contact, setContact] = useState(lead.contact_name ?? '')
  const [email, setEmail] = useState(lead.contact_email ?? '')
  const [phone, setPhone] = useState('')
  const [industry, setIndustry] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const already = lead.status === 'won'

  async function convert(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { data, error } = await supabase.rpc('convert_lead_to_client', {
      p_lead_id: lead.id,
      p_name: name,
      p_contact_name: contact,
      p_email: email,
      p_phone: phone,
      p_industry: industry,
    })
    setBusy(false)
    if (error || !data) return setError(error?.message ?? 'Conversion failed')
    navigate(`/clients/${data}`)
  }

  return (
    <form onSubmit={convert} className="space-y-3 rounded-xl border border-white/[0.06] p-3">
      <p className="text-sm text-zinc-300">
        {already ? 'Open the client made from this lead.' : 'Add as a client. The lead stays linked, so its history shows on the client page.'}
      </p>
      {!already && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Business name"><Input value={name} onChange={(e) => setName(e.target.value)} className="w-full" /></Field>
          <Field label="Industry"><Input value={industry} onChange={(e) => setIndustry(e.target.value)} className="w-full" /></Field>
          <Field label="Contact name"><Input value={contact} onChange={(e) => setContact(e.target.value)} className="w-full" /></Field>
          <Field label="Phone"><Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full" /></Field>
          <Field label="Email" className="sm:col-span-2"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full" /></Field>
        </div>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex gap-2">
        <Button size="sm" variant="primary" disabled={busy || !name.trim()}>{already ? 'Open client' : 'Convert to client'}</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Link to="/work?tab=clients" className="ml-auto self-center text-xs text-zinc-500 hover:text-zinc-200">All clients</Link>
      </div>
    </form>
  )
}
