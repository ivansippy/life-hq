import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeft, ExternalLink, Mail, Pencil, Phone, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { localDate, money } from '../lib/format'
import { dayMonth } from '../lib/dates'
import { useToday } from '../lib/useToday'
import { cx, label, surface, type Tone } from '../lib/styles'
import {
  CLIENT_FIELDS,
  CLIENT_STATUSES,
  INTERACTION_TYPES,
  STATUS_LABEL,
  STATUS_TONE,
  type Client,
  type ClientStatus,
  type Interaction,
  type InteractionType,
} from '../lib/clients'
import {
  DEAL_FIELDS,
  RETAINER_FIELDS,
  STAGE_LABEL,
  STAGE_TONE,
  loadServices,
  unit,
  type Deal,
  type Retainer,
  type Service,
} from '../lib/crm'
import { RetainerForm, RetainerList } from '../components/Pipeline'
import Invoices from '../components/Invoices'
import {
  Badge,
  Button,
  ErrorText,
  Field,
  IconButton,
  Input,
  Muted,
  PageHeader,
  SectionTitle,
  Segmented,
  Select,
  Textarea,
} from '../components/ui'

type ProjectRow = { id: string; name: string; status: 'active' | 'done' | 'paused'; deadline: string | null; quoted_amount: number | null }
type SourceLead = { id: string; name: string; why: string | null; url: string | null; status: string; created_at: string }
type Data = {
  client: Client
  projects: ProjectRow[]
  interactions: Interaction[]
  lead: SourceLead | null
  revenue: number
  payments: number
  deals: Deal[]
  retainers: Retainer[]
  services: Service[]
}

const PROJECT_TONE: Record<ProjectRow['status'], Tone> = { active: 'blue', done: 'green', paused: 'muted' }

export default function ClientDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [data, setData] = useState<Data | null>(null)
  const [editing, setEditing] = useState(false)
  const [addingRetainer, setAddingRetainer] = useState(false)
  const [error, setError] = useState('')

  const fetchData = useCallback(async (): Promise<Data | { error: string }> => {
    // The id comes from the address bar and goes into a filter string below, so check its shape first
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: 'Client not found' }
    const c = await supabase.from('clients').select(CLIENT_FIELDS).eq('id', id).maybeSingle()
    if (c.error) return { error: c.error.message }
    if (!c.data) return { error: 'Client not found' }
    const client = c.data as Client

    // Timeline = this client's entries plus the ones logged on the lead it came from
    const timeline = client.source_lead_id
      ? supabase.from('interactions').select('*').or(`client_id.eq.${id},lead_id.eq.${client.source_lead_id}`)
      : supabase.from('interactions').select('*').eq('client_id', id)

    const [p, i, inc, lead, d, r, services] = await Promise.all([
      supabase.from('projects').select('id, name, status, deadline, quoted_amount').eq('client_id', id).order('deadline', { ascending: false, nullsFirst: true }),
      timeline.order('date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('income').select('amount').eq('client_id', id),
      client.source_lead_id
        ? supabase.from('leads').select('id, name, why, url, status, created_at').eq('id', client.source_lead_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      supabase.from('deals').select(DEAL_FIELDS).eq('client_id', id).order('created_at', { ascending: false }),
      supabase.from('retainers').select(RETAINER_FIELDS).eq('client_id', id).order('start_date', { ascending: false }),
      loadServices().catch(() => [] as Service[]),
    ])
    const err = p.error ?? i.error ?? inc.error ?? lead.error ?? d.error ?? r.error
    if (err) return { error: err.message }
    return {
      client,
      projects: p.data as ProjectRow[],
      interactions: i.data as Interaction[],
      lead: lead.data as SourceLead | null,
      revenue: (inc.data ?? []).reduce((t, r) => t + Number(r.amount), 0),
      payments: (inc.data ?? []).length,
      deals: (d.data as unknown as Deal[]).map((x) => ({ ...x, value: Number(x.value) })),
      retainers: (r.data as unknown as Retainer[]).map((x) => ({ ...x, monthly_amount: Number(x.monthly_amount) })),
      services,
    }
  }, [id])

  const apply = useCallback((r: Data | { error: string }) => {
    if ('error' in r) return setError(r.error)
    setError('')
    setData(r)
  }, [])

  const reload = () => fetchData().then(apply)

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

  async function remove() {
    if (!data) return
    if (!confirm(`Delete ${data.client.name}? Its projects stay, without a client. Its timeline is deleted.`)) return
    const { error } = await supabase.from('clients').delete().eq('id', id)
    if (error) return setError(error.message)
    navigate('/work?tab=clients')
  }

  const back = (
    <Link to="/work?tab=clients" className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-200">
      <ArrowLeft className="size-4" />
      Clients
    </Link>
  )

  if (!data) {
    return (
      <div className="space-y-4">
        {back}
        {error ? <ErrorText>{error}</ErrorText> : <Muted>Loading…</Muted>}
      </div>
    )
  }

  const { client, projects, interactions, lead, revenue, payments, deals, retainers, services } = data
  const serviceById = new Map(services.map((s) => [s.id, s]))
  const mrr = retainers.filter((r) => r.status === 'active').reduce((t, r) => t + r.monthly_amount, 0)

  return (
    <div className="space-y-6">
      {back}

      <PageHeader
        title={client.name}
        subtitle={[client.industry, `Client since ${dayMonth(localDate(new Date(client.created_at)))}`].filter(Boolean).join(', ')}
      >
        <Badge tone={STATUS_TONE[client.status]}>{STATUS_LABEL[client.status]}</Badge>
      </PageHeader>

      {error && <ErrorText>{error}</ErrorText>}

      {/* Revenue + contact */}
      <section className="grid gap-3 sm:grid-cols-2">
        <div className={cx(surface, 'space-y-1 p-4')}>
          <p className="text-sm text-zinc-400">Lifetime revenue</p>
          <p className="text-2xl font-semibold tracking-tight text-emerald-400 tabular-nums">{money(revenue)}</p>
          <p className="text-xs text-zinc-500">
            {payments === 0 ? 'No payments tagged to this client yet' : `${payments} payment${payments === 1 ? '' : 's'}`}
            {mrr > 0 && `, ${money(mrr)}/mo in retainers`}
          </p>
        </div>

        {editing ? (
          <div className="sm:col-span-2">
            <EditClientForm
              client={client}
              onCancel={() => setEditing(false)}
              onSaved={() => {
                setEditing(false)
                reload()
              }}
              onDelete={remove}
            />
          </div>
        ) : (
          <div className={cx(surface, 'space-y-2 p-4')}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm text-zinc-400">Contact</p>
              <IconButton label="Edit client" onClick={() => setEditing(true)}>
                <Pencil className="size-4" />
              </IconButton>
            </div>
            {client.contact_name && <p className="text-zinc-100">{client.contact_name}</p>}
            {client.email && (
              <a href={`mailto:${client.email}`} className="flex items-center gap-2 text-sm text-zinc-300 hover:text-white">
                <Mail className="size-4 text-zinc-500" />
                <span className="truncate">{client.email}</span>
              </a>
            )}
            {client.phone && (
              <a href={`tel:${client.phone}`} className="flex items-center gap-2 text-sm text-zinc-300 hover:text-white">
                <Phone className="size-4 text-zinc-500" />
                {client.phone}
              </a>
            )}
            {!client.contact_name && !client.email && !client.phone && <Muted>No contact details yet.</Muted>}
          </div>
        )}
      </section>

      {client.notes && !editing && (
        <section className="space-y-2">
          <SectionTitle>Notes</SectionTitle>
          <p className={cx(surface, 'p-4 text-sm leading-relaxed whitespace-pre-wrap text-zinc-300')}>{client.notes}</p>
        </section>
      )}

      {/* Projects */}
      <section className="space-y-2">
        <SectionTitle aside={<Link to="/work" className="text-xs text-zinc-500 hover:text-zinc-200">Work</Link>}>
          Projects
        </SectionTitle>
        {projects.length === 0 ? (
          <Muted>No projects yet.</Muted>
        ) : (
          <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
            {projects.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-zinc-100">{p.name}</span>
                  {p.deadline && <span className="block text-xs text-zinc-500">Due {dayMonth(p.deadline)}</span>}
                </span>
                {p.quoted_amount != null && (
                  <span className="text-sm text-zinc-400 tabular-nums">{money(Number(p.quoted_amount))}</span>
                )}
                <Badge tone={PROJECT_TONE[p.status]}>{label(p.status)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Invoices */}
      <section className="space-y-2">
        <SectionTitle>Invoices</SectionTitle>
        <Invoices clientId={client.id} onChange={reload} />
      </section>

      {/* Retainers */}
      <section className="space-y-2">
        <SectionTitle
          aside={
            !addingRetainer && (
              <button type="button" onClick={() => setAddingRetainer(true)} className="text-xs text-zinc-500 hover:text-zinc-200">
                Add retainer
              </button>
            )
          }
        >
          Retainers
        </SectionTitle>
        {addingRetainer && (
          <RetainerForm
            clients={[{ id: client.id, name: client.name }]}
            services={services}
            onCancel={() => setAddingRetainer(false)}
            onSaved={() => {
              setAddingRetainer(false)
              reload()
            }}
          />
        )}
        <RetainerList retainers={retainers} serviceById={serviceById} onChange={reload} showClient={false} />
      </section>

      {/* Deals */}
      <section className="space-y-2">
        <SectionTitle aside={<Link to="/work?tab=pipeline" className="text-xs text-zinc-500 hover:text-zinc-200">Pipeline</Link>}>
          Deals
        </SectionTitle>
        {deals.length === 0 ? (
          <Muted>No deals yet.</Muted>
        ) : (
          <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
            {deals.map((d) => {
              const s = d.service_id ? serviceById.get(d.service_id) : undefined
              return (
                <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-zinc-100">{s?.name ?? 'Deal'}</span>
                    {d.notes && <span className="block truncate text-xs text-zinc-500">{d.notes}</span>}
                  </span>
                  <span className="text-sm text-zinc-400 tabular-nums">{money(d.value)}{unit(s?.kind)}</span>
                  <Badge tone={STAGE_TONE[d.stage]}>{STAGE_LABEL[d.stage]}</Badge>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* Timeline */}
      <section className="space-y-3">
        <SectionTitle>Timeline</SectionTitle>
        <LogInteractionForm clientId={client.id} onSaved={reload} />
        <Timeline items={interactions} lead={lead} onChange={reload} />
      </section>
    </div>
  )
}

function Timeline({ items, lead, onChange }: { items: Interaction[]; lead: SourceLead | null; onChange: () => void }) {
  async function remove(i: Interaction) {
    if (!confirm('Delete this entry?')) return
    await supabase.from('interactions').delete().eq('id', i.id)
    onChange()
  }

  return (
    <ol className="space-y-2">
      {items.map((i) => (
        <li key={i.id} className={cx(surface, 'flex gap-3 p-4')}>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              <Badge>{label(i.type)}</Badge>
              <span>{dayMonth(i.date)}</span>
              {i.lead_id && <span>while a lead</span>}
            </div>
            <p className="text-sm leading-relaxed whitespace-pre-wrap text-zinc-200">{i.summary}</p>
          </div>
          <IconButton label="Delete entry" danger onClick={() => remove(i)}>
            <Trash2 className="size-4" />
          </IconButton>
        </li>
      ))}

      {/* Where it started: the outreach lead this client came from */}
      {lead && (
        <li className={cx(surface, 'space-y-1 p-4')}>
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
            <Badge tone="blue">Lead</Badge>
            <span>Found {dayMonth(localDate(new Date(lead.created_at)))} through outreach</span>
          </div>
          {lead.why && <p className="text-sm leading-relaxed text-zinc-300">{lead.why}</p>}
          <div className="flex gap-4 pt-1 text-xs">
            <Link to="/outreach?track=client" className="text-zinc-400 hover:text-zinc-100">Open in Outreach</Link>
            {lead.url && (
              <a href={lead.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-100">
                Website
                <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        </li>
      )}

      {items.length === 0 && !lead && <Muted>Nothing logged yet.</Muted>}
    </ol>
  )
}

function LogInteractionForm({ clientId, onSaved }: { clientId: string; onSaved: () => void }) {
  const today = useToday()
  const [type, setType] = useState<InteractionType>('note')
  const [date, setDate] = useState('')
  const [summary, setSummary] = useState('')
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!summary.trim()) return setError('Write what happened')
    const { error } = await supabase
      .from('interactions')
      .insert({ client_id: clientId, type, date: date || today, summary: summary.trim() })
    if (error) return setError(error.message)
    setSummary('')
    setDate('')
    setError('')
    onSaved()
  }

  return (
    <form onSubmit={save} className={cx(surface, 'space-y-3 p-4')}>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented options={INTERACTION_TYPES} value={type} onChange={setType} />
        <Input type="date" value={date || today} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
      </div>
      <Textarea
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
        rows={2}
        placeholder="What happened"
        aria-label="Summary"
        className="w-full"
      />
      {error && <ErrorText>{error}</ErrorText>}
      <Button size="sm" variant="primary" disabled={!summary.trim()}>Log it</Button>
    </form>
  )
}

function EditClientForm({
  client,
  onSaved,
  onCancel,
  onDelete,
}: {
  client: Client
  onSaved: () => void
  onCancel: () => void
  onDelete: () => void
}) {
  const [f, setF] = useState({
    name: client.name,
    status: client.status,
    contact_name: client.contact_name ?? '',
    email: client.email ?? '',
    phone: client.phone ?? '',
    industry: client.industry ?? '',
    notes: client.notes ?? '',
  })
  const [error, setError] = useState('')
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return setError('Client needs a name')
    const blank = (s: string) => s.trim() || null
    const { error } = await supabase
      .from('clients')
      .update({
        name: f.name.trim(),
        status: f.status,
        contact_name: blank(f.contact_name),
        email: blank(f.email),
        phone: blank(f.phone),
        industry: blank(f.industry),
        notes: blank(f.notes),
        updated_at: new Date().toISOString(),
      })
      .eq('id', client.id)
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <form onSubmit={save} className={cx(surface, 'space-y-3 p-4 sm:p-5')}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Business name">
          <Input value={f.name} onChange={set('name')} className="w-full" />
        </Field>
        <Field label="Status">
          <Select value={f.status} onChange={(e) => setF((x) => ({ ...x, status: e.target.value as ClientStatus }))} className="w-full">
            {CLIENT_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </Field>
        <Field label="Contact name">
          <Input value={f.contact_name} onChange={set('contact_name')} className="w-full" />
        </Field>
        <Field label="Industry">
          <Input value={f.industry} onChange={set('industry')} placeholder="e.g. Restaurant" className="w-full" />
        </Field>
        <Field label="Email">
          <Input type="email" value={f.email} onChange={set('email')} className="w-full" />
        </Field>
        <Field label="Phone">
          <Input type="tel" value={f.phone} onChange={set('phone')} className="w-full" />
        </Field>
      </div>
      <Field label="Notes">
        <Textarea value={f.notes} onChange={set('notes')} rows={3} className="w-full" />
      </Field>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex items-center gap-2">
        <Button variant="primary">Save</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="button" variant="danger" className="ml-auto" onClick={onDelete}>Delete client</Button>
      </div>
    </form>
  )
}
