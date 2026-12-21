import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Mail, Pencil } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/format'
import { addDays, dayMonth, daysBetween } from '../lib/dates'
import { useToday } from '../lib/useToday'
import { cx, surface } from '../lib/styles'
import { ACCOUNTS, type Account } from '../lib/accounts'
import {
  INVOICE_FIELDS,
  INVOICE_LABEL,
  INVOICE_STATUSES,
  INVOICE_TONE,
  NET_DAYS,
  toInvoice,
  type Invoice,
  type InvoiceStatus,
} from '../lib/crm'
import { AddButton, Badge, Button, ErrorText, Field, IconButton, Input, Muted, Segmented, Select } from './ui'

type Option = { id: string; name: string }

/**
 * Invoices, grouped by what needs doing. Pass clientId to show one client's.
 * Nothing here emails anyone: "Open in email" drafts a message in the mail app, and
 * "Mark sent" only records that Ivan sent it.
 */
export default function Invoices({ clientId, onChange }: { clientId?: string; onChange?: () => void }) {
  const [invoices, setInvoices] = useState<Invoice[] | null>(null)
  const [clients, setClients] = useState<Option[]>([])
  const [adding, setAdding] = useState(false)
  const [showPaid, setShowPaid] = useState(false)
  const [error, setError] = useState('')

  const fetchData = useCallback(async () => {
    let q = supabase.from('invoices').select(INVOICE_FIELDS).order('due_date')
    if (clientId) q = q.eq('client_id', clientId)
    const [i, c] = await Promise.all([q, supabase.from('clients').select('id, name').neq('status', 'past').order('name')])
    const err = i.error ?? c.error
    if (err) return { error: err.message }
    return { invoices: (i.data as unknown as Invoice[]).map(toInvoice), clients: c.data ?? [] }
  }, [clientId])

  const apply = useCallback((r: Awaited<ReturnType<typeof fetchData>>) => {
    if ('error' in r) return setError(r.error ?? 'Load failed')
    setError('')
    setInvoices(r.invoices)
    setClients(r.clients)
  }, [])

  const reload = useCallback(() => {
    fetchData().then(apply)
    onChange?.()
  }, [fetchData, apply, onChange])

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

  if (!invoices) return error ? <ErrorText>{error}</ErrorText> : <Muted>Loading…</Muted>

  const groups: InvoiceStatus[] = ['overdue', 'draft', 'sent']
  const paid = invoices.filter((i) => i.status === 'paid').reverse()
  const outstanding = invoices.filter((i) => i.status === 'sent' || i.status === 'overdue').reduce((t, i) => t + i.amount, 0)

  return (
    <div className="space-y-4">
      {error && <ErrorText>{error}</ErrorText>}
      {outstanding > 0 && (
        <p className="px-1 text-sm text-zinc-500">
          <span className="text-zinc-200 tabular-nums">{money(outstanding)}</span> waiting to be paid
        </p>
      )}

      {adding ? (
        <AddInvoiceForm
          clients={clientId ? clients.filter((c) => c.id === clientId) : clients}
          fixedClient={clientId}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false)
            reload()
          }}
        />
      ) : (
        <AddButton onClick={() => setAdding(true)}>New invoice</AddButton>
      )}

      {groups.map((status) => {
        const rows = invoices.filter((i) => i.status === status)
        if (rows.length === 0) return null
        return (
          <div key={status} className="space-y-2">
            <p className="flex justify-between px-1 text-sm text-zinc-400">
              <span>{INVOICE_LABEL[status]}</span>
              <span className="tabular-nums">{money(rows.reduce((t, i) => t + i.amount, 0))}</span>
            </p>
            <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
              {rows.map((i) => <InvoiceRow key={i.id} invoice={i} showClient={!clientId} onChange={reload} />)}
            </ul>
          </div>
        )
      })}

      {invoices.length === paid.length && paid.length === 0 && <Muted>No invoices yet.</Muted>}

      {paid.length > 0 && (
        <div className="space-y-2">
          <button type="button" onClick={() => setShowPaid((v) => !v)} className="px-1 text-sm text-zinc-500 hover:text-zinc-200">
            {showPaid ? 'Hide' : 'Show'} paid invoices ({paid.length})
          </button>
          {showPaid && (
            <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
              {paid.map((i) => <InvoiceRow key={i.id} invoice={i} showClient={!clientId} onChange={reload} />)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

function InvoiceRow({ invoice: i, showClient, onChange }: { invoice: Invoice; showClient: boolean; onChange: () => void }) {
  const today = useToday()
  const [mode, setMode] = useState<'view' | 'pay' | 'edit'>('view')
  const [error, setError] = useState('')

  async function update(fields: Record<string, unknown>) {
    const { error } = await supabase.from('invoices').update(fields).eq('id', i.id)
    if (error) return setError(error.message)
    setMode('view')
    onChange()
  }

  const days = daysBetween(today, i.due_date)
  const dueText =
    i.status === 'paid'
      ? `paid ${dayMonth(i.paid_on ?? i.due_date)}`
      : days < 0
        ? `${-days}d overdue`
        : days === 0
          ? 'due today'
          : `due ${dayMonth(i.due_date)}`

  // A draft email in the default mail app, like outreach. Ivan reviews and sends it.
  const mailto = i.clients?.email
    ? `mailto:${i.clients.email}?subject=${encodeURIComponent(`Invoice ${i.number} from Waterfall Digital`)}&body=${encodeURIComponent(
        `Hi,\n\nHere is invoice ${i.number} for ${money(i.amount)}${i.memo ? ` (${i.memo})` : ''}, due ${dayMonth(i.due_date)}.\n\nThanks,\nIvan`,
      )}`
    : null

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2">
            <span className="truncate font-medium text-zinc-100">
              {showClient ? (
                <Link to={`/clients/${i.client_id}`} className="hover:underline">{i.clients?.name ?? 'Client'}</Link>
              ) : (
                i.number
              )}
            </span>
            {i.status !== 'paid' && <Badge tone={INVOICE_TONE[i.status]}>{INVOICE_LABEL[i.status]}</Badge>}
          </p>
          <p className="truncate text-sm text-zinc-500">
            {[showClient && i.number, i.memo ?? i.projects?.name, dueText].filter(Boolean).join(', ')}
          </p>
        </div>
        <span className={cx('text-sm tabular-nums', i.status === 'paid' ? 'text-emerald-400' : 'text-zinc-300')}>
          {money(i.amount)}
        </span>
        <IconButton label="Edit invoice" onClick={() => setMode(mode === 'edit' ? 'view' : 'edit')} className="-my-1 -mr-2">
          <Pencil className="size-4" />
        </IconButton>
      </div>

      {mode === 'view' && i.status !== 'paid' && (
        <div className="flex flex-wrap gap-2">
          {mailto && (
            <a href={mailto} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm text-zinc-300 hover:bg-white/[0.04]">
              <Mail className="size-4" />
              Open in email
            </a>
          )}
          {i.status === 'draft' && <Button size="sm" onClick={() => update({ status: 'sent' })}>Mark sent</Button>}
          <Button size="sm" variant="primary" onClick={() => setMode('pay')}>Mark paid</Button>
        </div>
      )}

      {mode === 'pay' && <PayForm invoice={i} onCancel={() => setMode('view')} onPay={update} />}
      {mode === 'edit' && <EditInvoiceForm invoice={i} onCancel={() => setMode('view')} onSave={update} onDeleted={onChange} />}
      {error && <ErrorText>{error}</ErrorText>}
    </li>
  )
}

function PayForm({
  invoice,
  onPay,
  onCancel,
}: {
  invoice: Invoice
  onPay: (f: Record<string, unknown>) => void
  onCancel: () => void
}) {
  const today = useToday()
  const [date, setDate] = useState('')
  const [account, setAccount] = useState<Account>(invoice.account)
  return (
    <div className="space-y-2 rounded-xl border border-white/[0.06] p-3">
      <p className="text-sm text-zinc-400">This logs {money(invoice.amount)} as client income.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Paid on">
          <Input type="date" value={date || today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Segmented options={ACCOUNTS} value={account} onChange={setAccount} />
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="primary" onClick={() => onPay({ status: 'paid', paid_on: date || today, account })}>
          Mark paid
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

function EditInvoiceForm({
  invoice: i,
  onSave,
  onCancel,
  onDeleted,
}: {
  invoice: Invoice
  onSave: (f: Record<string, unknown>) => void
  onCancel: () => void
  onDeleted: () => void
}) {
  const [amount, setAmount] = useState(String(i.amount))
  const [due, setDue] = useState(i.due_date)
  const [memo, setMemo] = useState(i.memo ?? '')
  const [status, setStatus] = useState<InvoiceStatus>(i.status)
  const [error, setError] = useState('')

  function save() {
    const n = Number(amount)
    if (!(n > 0)) return setError('Amount must be above 0')
    if (i.status === 'paid' && status !== 'paid' && !confirm('Undo paid? This removes the income entry it created.')) return
    onSave({ amount: n, due_date: due, memo: memo.trim() || null, status })
  }

  async function remove() {
    const msg =
      i.status === 'paid'
        ? `Delete ${i.number}? The income it logged stays on the Money page.`
        : `Delete ${i.number}?`
    if (!confirm(msg)) return
    const { error } = await supabase.from('invoices').delete().eq('id', i.id)
    if (error) return setError(error.message)
    onDeleted()
  }

  return (
    <div className="space-y-3 rounded-xl border border-white/[0.06] p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Amount ($)">
          <Input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full" />
        </Field>
        <Field label="Due date">
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="w-full" />
        </Field>
        <Field label="What it's for">
          <Input value={memo} onChange={(e) => setMemo(e.target.value)} className="w-full" />
        </Field>
        <Field label="Status">
          <Select value={status} onChange={(e) => setStatus(e.target.value as InvoiceStatus)} className="w-full">
            {INVOICE_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </Field>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="primary" onClick={save}>Save</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button size="sm" variant="danger" className="ml-auto" onClick={remove}>Delete</Button>
      </div>
    </div>
  )
}

function AddInvoiceForm({
  clients,
  fixedClient,
  onSaved,
  onCancel,
}: {
  clients: Option[]
  fixedClient?: string
  onSaved: () => void
  onCancel: () => void
}) {
  const today = useToday()
  const [clientId, setClientId] = useState(fixedClient ?? clients[0]?.id ?? '')
  const [projects, setProjects] = useState<(Option & { quoted_amount: number | null })[]>([])
  const [projectId, setProjectId] = useState('')
  const [amount, setAmount] = useState('')
  const [issued, setIssued] = useState('')
  const [due, setDue] = useState('')
  const [memo, setMemo] = useState('')
  const [error, setError] = useState('')

  // The chosen client's projects, so an invoice can point at one
  useEffect(() => {
    if (!clientId) return
    supabase
      .from('projects')
      .select('id, name, quoted_amount')
      .eq('client_id', clientId)
      .order('deadline', { ascending: false, nullsFirst: true })
      .then(({ data }) => setProjects((data ?? []) as (Option & { quoted_amount: number | null })[]))
  }, [clientId])

  function pickProject(id: string) {
    setProjectId(id)
    const p = projects.find((x) => x.id === id)
    if (p?.quoted_amount != null && !amount) setAmount(String(Number(p.quoted_amount)))
  }

  const issuedOn = issued || today
  const dueOn = due || addDays(issuedOn, NET_DAYS)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!clientId) return setError('Pick a client')
    const n = Number(amount)
    if (!(n > 0)) return setError('Amount must be above 0')
    const { error } = await supabase.from('invoices').insert({
      client_id: clientId,
      project_id: projectId || null,
      amount: n,
      issued_on: issuedOn,
      due_date: dueOn,
      memo: memo.trim() || null,
    })
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <form onSubmit={save} className={cx(surface, 'space-y-3 p-4 sm:p-5')}>
      <div>
        <h2 className="font-medium">New invoice</h2>
        <p className="text-sm text-zinc-500">Saved as a draft with the next number. Due in {NET_DAYS} days unless you change it.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {!fixedClient && (
          <Field label="Client">
            <Select
              value={clientId}
              onChange={(e) => {
                setClientId(e.target.value)
                setProjectId('')
              }}
              className="w-full"
            >
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Project">
          <Select value={projectId} onChange={(e) => pickProject(e.target.value)} className="w-full">
            <option value="">None</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Amount ($)">
          <Input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full" />
        </Field>
        <Field label="What it's for">
          <Input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="e.g. Website build, 50% deposit" className="w-full" />
        </Field>
        <Field label="Issued">
          <Input type="date" value={issuedOn} onChange={(e) => setIssued(e.target.value)} className="w-full" />
        </Field>
        <Field label="Due">
          <Input type="date" value={dueOn} onChange={(e) => setDue(e.target.value)} className="w-full" />
        </Field>
      </div>
      {clients.length === 0 && <Muted>Add a client first.</Muted>}
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button variant="primary">Save draft</Button>
      </div>
    </form>
  )
}
