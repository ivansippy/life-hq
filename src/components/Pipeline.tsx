import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ChevronRight, Pencil } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/format'
import { dayMonth } from '../lib/dates'
import { useToday } from '../lib/useToday'
import { cx, surface } from '../lib/styles'
import {
  DEAL_FIELDS,
  OPEN_STAGES,
  RETAINER_FIELDS,
  RETAINER_STATUSES,
  STAGES,
  STAGE_LABEL,
  dealWho,
  loadServices,
  nextStage,
  priceLabel,
  unit,
  type Deal,
  type DealStage,
  type Retainer,
  type RetainerStatus,
  type Service,
} from '../lib/crm'
import { AddButton, Button, ErrorText, Field, IconButton, Input, Muted, SectionTitle, Select, Textarea } from './ui'

type Option = { id: string; name: string }
type Data = { deals: Deal[]; retainers: Retainer[]; services: Service[]; clients: Option[]; leads: Option[] }

export default function Pipeline({ onChange }: { onChange: () => void }) {
  const [data, setData] = useState<Data | null>(null)
  const [adding, setAdding] = useState<'deal' | 'retainer' | null>(null)
  const [justWon, setJustWon] = useState<string | null>(null)
  const [showClosed, setShowClosed] = useState(false)
  const [error, setError] = useState('')

  const fetchData = useCallback(async (): Promise<Data | { error: string }> => {
    try {
      const [d, r, services, c, l] = await Promise.all([
        supabase.from('deals').select(DEAL_FIELDS).order('expected_close', { nullsFirst: false }).order('created_at'),
        supabase.from('retainers').select(RETAINER_FIELDS).order('status').order('next_bill_date'),
        loadServices(),
        supabase.from('clients').select('id, name').neq('status', 'past').order('name'),
        // Deals can start on a client lead before it becomes a client
        supabase.from('leads').select('id, name').eq('track', 'client').not('status', 'in', '(passed,won)').order('name'),
      ])
      const err = d.error ?? r.error ?? c.error ?? l.error
      if (err) return { error: err.message }
      return {
        deals: (d.data as unknown as Deal[]).map((x) => ({ ...x, value: Number(x.value) })),
        retainers: (r.data as unknown as Retainer[]).map((x) => ({ ...x, monthly_amount: Number(x.monthly_amount) })),
        services,
        clients: c.data ?? [],
        leads: l.data ?? [],
      }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [])

  const apply = useCallback((r: Data | { error: string }) => {
    if ('error' in r) return setError(r.error)
    setError('')
    setData(r)
  }, [])

  const reload = useCallback(() => {
    fetchData().then(apply)
    onChange()
  }, [fetchData, apply, onChange])

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

  const serviceById = useMemo(() => new Map(data?.services.map((s) => [s.id, s]) ?? []), [data])

  if (!data) return error ? <ErrorText>{error}</ErrorText> : <Muted>Loading…</Muted>

  const open = data.deals.filter((d) => (OPEN_STAGES as readonly string[]).includes(d.stage))
  const closed = data.deals.filter((d) => !(OPEN_STAGES as readonly string[]).includes(d.stage)).reverse()
  const won = justWon ? data.deals.find((d) => d.id === justWon) : undefined

  return (
    <div className="space-y-6">
      {error && <ErrorText>{error}</ErrorText>}

      {won && (
        <WonNextStep
          deal={won}
          service={won.service_id ? serviceById.get(won.service_id) : undefined}
          onDone={() => {
            setJustWon(null)
            reload()
          }}
          onRefresh={reload}
        />
      )}

      <section className="space-y-3">
        <SectionTitle>Deals</SectionTitle>
        {adding === 'deal' ? (
          <AddDealForm
            data={data}
            onCancel={() => setAdding(null)}
            onSaved={() => {
              setAdding(null)
              reload()
            }}
          />
        ) : (
          <AddButton onClick={() => setAdding('deal')}>Add deal</AddButton>
        )}

        {OPEN_STAGES.map((stage) => {
          const rows = open.filter((d) => d.stage === stage)
          if (rows.length === 0) return null
          const total = rows.reduce((t, d) => t + d.value, 0)
          return (
            <div key={stage} className="space-y-2">
              <p className="flex justify-between px-1 text-sm text-zinc-400">
                <span>{STAGE_LABEL[stage]}</span>
                <span className="tabular-nums">{money(total)}</span>
              </p>
              <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
                {rows.map((d) => (
                  <DealRow
                    key={d.id}
                    deal={d}
                    service={d.service_id ? serviceById.get(d.service_id) : undefined}
                    services={data.services}
                    onChange={reload}
                    onWon={() => setJustWon(d.id)}
                  />
                ))}
              </ul>
            </div>
          )
        })}
        {open.length === 0 && <Muted>No open deals.</Muted>}

        {closed.length > 0 && (
          <div className="space-y-2">
            <button type="button" onClick={() => setShowClosed((v) => !v)} className="px-1 text-sm text-zinc-500 hover:text-zinc-200">
              {showClosed ? 'Hide' : 'Show'} closed deals ({closed.length})
            </button>
            {showClosed && (
              <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
                {closed.map((d) => (
                  <DealRow
                    key={d.id}
                    deal={d}
                    service={d.service_id ? serviceById.get(d.service_id) : undefined}
                    services={data.services}
                    onChange={reload}
                    onWon={() => setJustWon(d.id)}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <SectionTitle>Retainers</SectionTitle>
        {adding === 'retainer' ? (
          <RetainerForm
            clients={data.clients}
            services={data.services}
            onCancel={() => setAdding(null)}
            onSaved={() => {
              setAdding(null)
              reload()
            }}
          />
        ) : (
          <AddButton onClick={() => setAdding('retainer')}>Add retainer</AddButton>
        )}
        <RetainerList retainers={data.retainers} serviceById={serviceById} onChange={reload} />
      </section>
    </div>
  )
}

function DealRow({
  deal,
  service,
  services,
  onChange,
  onWon,
}: {
  deal: Deal
  service?: Service
  services: Service[]
  onChange: () => void
  onWon: () => void
}) {
  const [editing, setEditing] = useState(false)
  const next = nextStage(deal.stage)
  const isOpen = (OPEN_STAGES as readonly string[]).includes(deal.stage)

  async function setStage(stage: DealStage) {
    const { error } = await supabase.from('deals').update({ stage }).eq('id', deal.id)
    if (error) return alert(error.message)
    if (stage === 'won') onWon()
    onChange()
  }

  if (editing) {
    return (
      <li className="p-4">
        <EditDealForm
          deal={deal}
          services={services}
          onCancel={() => setEditing(false)}
          onSaved={(stage) => {
            setEditing(false)
            if (stage === 'won' && deal.stage !== 'won') onWon()
            onChange()
          }}
        />
      </li>
    )
  }

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-zinc-100">
            {deal.client_id ? (
              <Link to={`/clients/${deal.client_id}`} className="hover:underline">{dealWho(deal)}</Link>
            ) : (
              dealWho(deal)
            )}
          </p>
          <p className="truncate text-sm text-zinc-500">
            {[
              service?.name,
              !deal.client_id && 'lead',
              deal.expected_close && isOpen && `close by ${dayMonth(deal.expected_close)}`,
              !isOpen && deal.closed_on && `${STAGE_LABEL[deal.stage].toLowerCase()} ${dayMonth(deal.closed_on)}`,
            ]
              .filter(Boolean)
              .join(', ')}
          </p>
        </div>
        <span className={cx('text-sm tabular-nums', deal.stage === 'won' ? 'text-emerald-400' : 'text-zinc-300')}>
          {money(deal.value)}
          {unit(service?.kind)}
        </span>
        <IconButton label="Edit deal" onClick={() => setEditing(true)} className="-my-1 -mr-2">
          <Pencil className="size-4" />
        </IconButton>
      </div>
      {isOpen && (
        <div className="flex flex-wrap gap-2">
          {next && (
            <Button size="sm" onClick={() => setStage(next)}>
              Move to {STAGE_LABEL[next].toLowerCase()}
              <ChevronRight className="size-4" />
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={() => setStage('won')}>Won</Button>
          <Button size="sm" variant="ghost" onClick={() => setStage('lost')}>Lost</Button>
        </div>
      )}
    </li>
  )
}

/** Choosing a service fills in its price, unless a value was typed */
function useServiceValue(services: Service[], initialService = '', initialValue = '') {
  const [serviceId, setServiceId] = useState(initialService)
  const [value, setValue] = useState(initialValue)
  const [typed, setTyped] = useState(initialValue !== '')
  const pick = (id: string) => {
    setServiceId(id)
    const s = services.find((x) => x.id === id)
    if (s && !typed) setValue(String(s.price))
  }
  const type = (v: string) => {
    setValue(v)
    setTyped(v !== '')
  }
  return { serviceId, value, pick, type }
}

function AddDealForm({ data, onSaved, onCancel }: { data: Data; onSaved: () => void; onCancel: () => void }) {
  // "c:<id>" for a client, "l:<id>" for a lead
  const [who, setWho] = useState(data.clients[0] ? `c:${data.clients[0].id}` : data.leads[0] ? `l:${data.leads[0].id}` : '')
  const sv = useServiceValue(data.services)
  const [stage, setStage] = useState<DealStage>('snapshot_sent')
  const [close, setClose] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!who) return setError('Pick a client or lead')
    const n = Number(sv.value || 0)
    if (!(n >= 0)) return setError('Value must be a number')
    const [kind, id] = who.split(':')
    const { error } = await supabase.from('deals').insert({
      client_id: kind === 'c' ? id : null,
      lead_id: kind === 'l' ? id : null,
      service_id: sv.serviceId || null,
      value: n,
      stage,
      expected_close: close || null,
      notes: notes.trim() || null,
    })
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <form onSubmit={save} className={cx(surface, 'space-y-3 p-4 sm:p-5')}>
      <h2 className="font-medium">New deal</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="With">
          <Select value={who} onChange={(e) => setWho(e.target.value)} className="w-full">
            {data.clients.length > 0 && (
              <optgroup label="Clients">
                {data.clients.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.name}</option>)}
              </optgroup>
            )}
            {data.leads.length > 0 && (
              <optgroup label="Client leads">
                {data.leads.map((l) => <option key={l.id} value={`l:${l.id}`}>{l.name}</option>)}
              </optgroup>
            )}
          </Select>
        </Field>
        <Field label="Service">
          <ServiceSelect services={data.services} value={sv.serviceId} onChange={sv.pick} />
        </Field>
        <Field label="Value ($)">
          <Input type="number" inputMode="decimal" min="0" value={sv.value} onChange={(e) => sv.type(e.target.value)} className="w-full" />
        </Field>
        <Field label="Stage">
          <Select value={stage} onChange={(e) => setStage(e.target.value as DealStage)} className="w-full">
            {STAGES.filter((s) => (OPEN_STAGES as readonly string[]).includes(s.value)).map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Expected close">
          <Input type="date" value={close} onChange={(e) => setClose(e.target.value)} className="w-full" />
        </Field>
      </div>
      <Field label="Notes">
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="w-full" />
      </Field>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button variant="primary">Save deal</Button>
      </div>
    </form>
  )
}

function EditDealForm({
  deal,
  services,
  onSaved,
  onCancel,
}: {
  deal: Deal
  services: Service[]
  onSaved: (stage: DealStage) => void
  onCancel: () => void
}) {
  const sv = useServiceValue(services, deal.service_id ?? '', String(deal.value))
  const [stage, setStage] = useState<DealStage>(deal.stage)
  const [close, setClose] = useState(deal.expected_close ?? '')
  const [notes, setNotes] = useState(deal.notes ?? '')
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const n = Number(sv.value || 0)
    if (!(n >= 0)) return setError('Value must be a number')
    const { error } = await supabase
      .from('deals')
      .update({ service_id: sv.serviceId || null, value: n, stage, expected_close: close || null, notes: notes.trim() || null })
      .eq('id', deal.id)
    if (error) return setError(error.message)
    onSaved(stage)
  }

  async function remove() {
    if (!confirm(`Delete this deal with ${dealWho(deal)}?`)) return
    const { error } = await supabase.from('deals').delete().eq('id', deal.id)
    if (error) return setError(error.message)
    onSaved(deal.stage)
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <p className="font-medium">{dealWho(deal)}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Service">
          <ServiceSelect services={services} value={sv.serviceId} onChange={sv.pick} />
        </Field>
        <Field label="Value ($)">
          <Input type="number" inputMode="decimal" min="0" value={sv.value} onChange={(e) => sv.type(e.target.value)} className="w-full" />
        </Field>
        <Field label="Stage">
          <Select value={stage} onChange={(e) => setStage(e.target.value as DealStage)} className="w-full">
            {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </Field>
        <Field label="Expected close">
          <Input type="date" value={close} onChange={(e) => setClose(e.target.value)} className="w-full" />
        </Field>
      </div>
      <Field label="Notes">
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="w-full" />
      </Field>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="primary">Save</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button size="sm" type="button" variant="danger" className="ml-auto" onClick={remove}>Delete</Button>
      </div>
    </form>
  )
}

export function ServiceSelect({
  services,
  value,
  onChange,
  kinds,
}: {
  services: Service[]
  value: string
  onChange: (id: string) => void
  kinds?: Service['kind'][]
}) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} className="w-full">
      <option value="">No service</option>
      {services
        .filter((s) => (s.active || s.id === value) && (!kinds || kinds.includes(s.kind)))
        .map((s) => (
          <option key={s.id} value={s.id}>
            {s.name} ({priceLabel(s)})
          </option>
        ))}
    </Select>
  )
}

/**
 * After a deal is won: turn it into the work. A lead becomes a client first,
 * then a one time service becomes a project and a monthly service becomes a retainer.
 */
function WonNextStep({
  deal,
  service,
  onDone,
  onRefresh,
}: {
  deal: Deal
  service?: Service
  onDone: () => void
  onRefresh: () => void
}) {
  const today = useToday()
  const [name, setName] = useState(service?.name ?? '')
  const [deadline, setDeadline] = useState('')
  const [start, setStart] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const recurring = service?.kind === 'recurring'

  async function convert() {
    if (!deal.lead_id) return
    setBusy(true)
    const { error } = await supabase.rpc('convert_lead_to_client', { p_lead_id: deal.lead_id })
    setBusy(false)
    if (error) return setError(error.message)
    onRefresh()
  }

  async function createProject() {
    if (!name.trim()) return setError('Project needs a name')
    setBusy(true)
    const { data, error } = await supabase
      .from('projects')
      .insert({
        client_id: deal.client_id,
        name: name.trim(),
        deadline: deadline || null,
        quoted_amount: deal.value || null,
        service_id: deal.service_id,
      })
      .select('id')
      .single()
    if (!error) await supabase.from('deals').update({ project_id: data.id }).eq('id', deal.id)
    setBusy(false)
    if (error) return setError(error.message)
    onDone()
  }

  async function startRetainer() {
    if (!(deal.value > 0)) return setError('Set a monthly value on the deal first')
    setBusy(true)
    const date = start || today
    const { error } = await supabase.from('retainers').insert({
      client_id: deal.client_id,
      service_id: deal.service_id,
      monthly_amount: deal.value,
      start_date: date,
      next_bill_date: date,
    })
    setBusy(false)
    if (error) return setError(error.message)
    onDone()
  }

  return (
    <section className={cx(surface, 'space-y-3 border-emerald-500/20 p-4 sm:p-5')}>
      <div>
        <h2 className="font-medium">
          Won: {dealWho(deal)}, <span className="text-emerald-400">{money(deal.value)}{unit(service?.kind)}</span>
        </h2>
        <p className="text-sm text-zinc-500">
          {!deal.client_id
            ? 'This is still a lead. Make it a client to start the work.'
            : recurring
              ? 'Start the retainer so it counts toward MRR.'
              : 'Set up the project so it gets planned and scheduled.'}
        </p>
      </div>

      {!deal.client_id ? (
        deal.leads?.track === 'client' ? (
          <Button size="sm" variant="primary" disabled={busy} onClick={convert}>Convert lead to client</Button>
        ) : (
          <Muted>Only client leads can become clients.</Muted>
        )
      ) : recurring ? (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Start date">
            <Input type="date" value={start || today} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Button size="sm" variant="primary" disabled={busy} onClick={startRetainer}>Start retainer</Button>
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <Field label="Project name">
            <Input value={name} onChange={(e) => setName(e.target.value)} className="w-full" />
          </Field>
          <Field label="Deadline">
            <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </Field>
          <Button size="sm" variant="primary" disabled={busy} onClick={createProject}>Create project</Button>
        </div>
      )}

      {error && <ErrorText>{error}</ErrorText>}
      <Button size="sm" variant="ghost" onClick={onDone}>Not now</Button>
    </section>
  )
}

export function RetainerForm({
  clients,
  services,
  initial,
  onSaved,
  onCancel,
}: {
  clients: Option[]
  services: Service[]
  initial?: { clientId?: string; serviceId?: string; amount?: number }
  onSaved: () => void
  onCancel: () => void
}) {
  const today = useToday()
  const [clientId, setClientId] = useState(initial?.clientId ?? clients[0]?.id ?? '')
  const sv = useServiceValue(services, initial?.serviceId ?? '', initial?.amount ? String(initial.amount) : '')
  const [start, setStart] = useState('')
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!clientId) return setError('Pick a client')
    const n = Number(sv.value)
    if (!(n > 0)) return setError('Monthly amount must be above 0')
    const date = start || today
    const { error } = await supabase.from('retainers').insert({
      client_id: clientId,
      service_id: sv.serviceId || null,
      monthly_amount: n,
      start_date: date,
      next_bill_date: date,
    })
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <form onSubmit={save} className={cx(surface, 'space-y-3 p-4 sm:p-5')}>
      <h2 className="font-medium">New retainer</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Client">
          <Select value={clientId} onChange={(e) => setClientId(e.target.value)} className="w-full">
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Service">
          <ServiceSelect services={services} value={sv.serviceId} onChange={sv.pick} kinds={['recurring']} />
        </Field>
        <Field label="Monthly amount ($)">
          <Input type="number" inputMode="decimal" min="0" value={sv.value} onChange={(e) => sv.type(e.target.value)} className="w-full" />
        </Field>
        <Field label="Start date (first bill)">
          <Input type="date" value={start || today} onChange={(e) => setStart(e.target.value)} className="w-full" />
        </Field>
      </div>
      {clients.length === 0 && <Muted>Add a client first.</Muted>}
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button variant="primary">Save retainer</Button>
      </div>
    </form>
  )
}

export function RetainerList({
  retainers,
  serviceById,
  onChange,
  showClient = true,
}: {
  retainers: Retainer[]
  serviceById: Map<string, Service>
  onChange: () => void
  showClient?: boolean
}) {
  async function setStatus(r: Retainer, status: RetainerStatus) {
    const { error } = await supabase
      .from('retainers')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', r.id)
    if (error) return alert(error.message)
    onChange()
  }

  if (retainers.length === 0) return <Muted>No retainers yet.</Muted>

  return (
    <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
      {retainers.map((r) => {
        const service = r.service_id ? serviceById.get(r.service_id) : undefined
        const title = showClient ? (r.clients?.name ?? 'Client') : (service?.name ?? 'Retainer')
        const sub = [
          showClient && service?.name,
          r.status === 'active' && r.next_bill_date && `next bill ${dayMonth(r.next_bill_date)}`,
        ]
          .filter(Boolean)
          .join(', ')
        return (
          <li key={r.id} className="flex items-center gap-3 px-4 py-3">
            <span className="min-w-0 flex-1">
              {showClient ? (
                <Link to={`/clients/${r.client_id}`} className="block truncate text-zinc-100 hover:underline">{title}</Link>
              ) : (
                <span className="block truncate text-zinc-100">{title}</span>
              )}
              {sub && <span className="block truncate text-xs text-zinc-500">{sub}</span>}
            </span>
            <span className={cx('text-sm tabular-nums', r.status === 'active' ? 'text-emerald-400' : 'text-zinc-500')}>
              {money(r.monthly_amount)}/mo
            </span>
            <Select
              value={r.status}
              onChange={(e) => setStatus(r, e.target.value as RetainerStatus)}
              aria-label="Retainer status"
              className="w-32"
            >
              {RETAINER_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </Select>
          </li>
        )
      })}
    </ul>
  )
}
