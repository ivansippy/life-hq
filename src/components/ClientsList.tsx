import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ChevronRight, Search } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/format'
import { cx, surface } from '../lib/styles'
import {
  CLIENT_FIELDS,
  CLIENT_STATUSES,
  STATUS_LABEL,
  STATUS_TONE,
  contactLine,
  type Client,
  type ClientStatus,
} from '../lib/clients'
import { AddButton, Badge, Button, ErrorText, Field, Input, Muted, Segmented, Select } from './ui'

const FILTERS = [{ value: 'all', label: 'All' }, ...CLIENT_STATUSES] as const
type Filter = (typeof FILTERS)[number]['value']

export default function ClientsList() {
  const [clients, setClients] = useState<Client[]>([])
  const [revenue, setRevenue] = useState<Map<string, number>>(new Map())
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')

  // Fetch and apply are split so the effect only sets state in a callback
  const fetchData = useCallback(async () => {
    const [c, inc] = await Promise.all([
      supabase.from('clients').select(CLIENT_FIELDS).order('name'),
      supabase.from('income').select('client_id, amount').not('client_id', 'is', null),
    ])
    const err = c.error ?? inc.error
    if (err) return { error: err.message }
    const totals = new Map<string, number>()
    for (const r of inc.data ?? []) totals.set(r.client_id, (totals.get(r.client_id) ?? 0) + Number(r.amount))
    return { clients: c.data as Client[], revenue: totals }
  }, [])

  const apply = useCallback((r: Awaited<ReturnType<typeof fetchData>>) => {
    if ('error' in r) return setError(r.error ?? 'Load failed')
    setError('')
    setClients(r.clients)
    setRevenue(r.revenue)
  }, [])

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return clients.filter(
      (c) =>
        (filter === 'all' || c.status === filter) &&
        (!q || [c.name, c.contact_name, c.email, c.industry].some((v) => v?.toLowerCase().includes(q))),
    )
  }, [clients, query, filter])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-600" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search clients"
            aria-label="Search clients"
            className="w-full pl-9"
          />
        </div>
        <Segmented options={FILTERS} value={filter} onChange={setFilter} />
      </div>

      {error && <ErrorText>{error}</ErrorText>}

      {adding ? (
        <AddClientForm
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false)
            fetchData().then(apply)
          }}
        />
      ) : (
        <AddButton onClick={() => setAdding(true)}>Add client</AddButton>
      )}

      {shown.length === 0 ? (
        <Muted>{clients.length === 0 ? 'No clients yet.' : 'No clients match.'}</Muted>
      ) : (
        <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
          {shown.map((c) => {
            const total = revenue.get(c.id) ?? 0
            const sub = [contactLine(c), c.industry].filter(Boolean).join(', ')
            return (
              <li key={c.id}>
                <Link to={`/clients/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.02]">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-medium text-zinc-100">{c.name}</span>
                      <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                    </span>
                    {sub && <span className="block truncate text-sm text-zinc-500">{sub}</span>}
                  </span>
                  {total > 0 && <span className="text-sm text-emerald-400 tabular-nums">{money(total)}</span>}
                  <ChevronRight className="size-4 shrink-0 text-zinc-600" />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function AddClientForm({ onSaved, onCancel }: { onSaved: () => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [status, setStatus] = useState<ClientStatus>('active')
  const [contact, setContact] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Client needs a name')
    const { error } = await supabase.from('clients').insert({
      name: name.trim(),
      status,
      contact_name: contact.trim() || null,
      email: email.trim() || null,
    })
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <form onSubmit={save} className={cx(surface, 'space-y-3 p-4 sm:p-5')}>
      <h2 className="font-medium">New client</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Business name">
          <Input value={name} onChange={(e) => setName(e.target.value)} className="w-full" autoFocus />
        </Field>
        <Field label="Status">
          <Select value={status} onChange={(e) => setStatus(e.target.value as ClientStatus)} className="w-full">
            {CLIENT_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </Field>
        <Field label="Contact name">
          <Input value={contact} onChange={(e) => setContact(e.target.value)} className="w-full" />
        </Field>
        <Field label="Email">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full" />
        </Field>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button variant="primary">Save client</Button>
      </div>
    </form>
  )
}
