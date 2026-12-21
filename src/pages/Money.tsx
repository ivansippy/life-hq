import { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { useToday } from '../lib/useToday'
import { supabase } from '../lib/supabase'
import { money, localDate } from '../lib/format'
import { dayMonth, monthRange } from '../lib/dates'
import { loadMonthlyTarget } from '../lib/crm'
import { cx, label as nice, surface } from '../lib/styles'
import { Button, ErrorText, IconButton, Input, Muted, PageHeader, Progress, SectionTitle, Segmented, Select } from '../components/ui'
import AccountsCard from '../components/AccountsCard'
import { ACCOUNTS, expenseAccount, incomeAccount, type Account } from '../lib/accounts'

const INCOME_SOURCES = ['job', 'client', 'sponsor', 'other']
const EXPENSE_CATEGORIES = ['travel', 'lodging', 'food', 'entry_fees', 'equipment', 'other']
const KINDS = [
  { value: 'income', label: 'Income' },
  { value: 'expense', label: 'Expense' },
] as const

type Kind = 'income' | 'expense'
type Entry = {
  id: string
  kind: Kind
  label: string
  memo: string | null
  amount: number
  date: string
  account: Account | null
}

export default function Money() {
  const [entries, setEntries] = useState<Entry[]>([])
  const [kind, setKind] = useState<Kind>('income')
  const [amount, setAmount] = useState('')
  const [label, setLabel] = useState('job')
  const [memo, setMemo] = useState('')
  const [date, setDate] = useState(localDate())
  // Account follows the category until you pick one yourself
  const [account, setAccount] = useState<Account>('personal')
  const [accountPicked, setAccountPicked] = useState(false)
  const [clients, setClients] = useState<{ id: string; name: string }[]>([])
  const [clientId, setClientId] = useState('')
  const [target, setTarget] = useState(0)
  const [version, setVersion] = useState(0) // bumps after every change so balances reload
  const [error, setError] = useState('')
  const today = useToday()
  const { start, end, name } = monthRange(today)

  // Fetch only returns data; apply puts it in state. Keeps the effect free of direct setState calls.
  const fetchData = useCallback(async () => {
    const [inc, exp, cl] = await Promise.all([
      supabase.from('income').select('id, source_type, memo, amount, received_on, account')
        .gte('received_on', start).lt('received_on', end),
      supabase.from('expenses').select('id, category, memo, amount, spent_on, account')
        .gte('spent_on', start).lt('spent_on', end),
      supabase.from('clients').select('id, name').neq('status', 'past').order('name'),
    ])
    const clients = cl.error ? null : cl.data
    if (inc.error || exp.error) return { clients, error: (inc.error ?? exp.error)!.message }
    const all: Entry[] = [
      ...inc.data.map((r) => ({
        id: r.id, kind: 'income' as const, label: r.source_type,
        memo: r.memo, amount: Number(r.amount), date: r.received_on, account: r.account,
      })),
      ...exp.data.map((r) => ({
        id: r.id, kind: 'expense' as const, label: r.category,
        memo: r.memo, amount: Number(r.amount), date: r.spent_on, account: r.account,
      })),
    ]
    all.sort((a, b) => b.date.localeCompare(a.date))
    return { clients, entries: all }
  }, [start, end])

  const apply = useCallback((r: Awaited<ReturnType<typeof fetchData>>) => {
    if (r.clients) setClients(r.clients)
    if ('error' in r) return setError(r.error ?? 'Load failed')
    setEntries(r.entries)
    setVersion((v) => v + 1)
  }, [])

  const load = () => fetchData().then(apply)

  // Reloads when the month changes too (start/end come from today)
  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])
  useEffect(() => { loadMonthlyTarget().then(setTarget) }, [])

  function pickLabel(k: Kind, l: string) {
    setLabel(l)
    if (!accountPicked) setAccount(k === 'income' ? incomeAccount(l) : expenseAccount(l))
  }

  function switchKind(k: Kind) {
    setKind(k)
    pickLabel(k, k === 'income' ? 'job' : 'travel')
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const n = Number(amount)
    if (!(n > 0)) {
      setError('Enter an amount above $0')
      return
    }
    const { error } =
      kind === 'income'
        ? await supabase.from('income').insert({
            source_type: label, memo: memo || null, amount: n, received_on: date, account,
            // Tagging the client makes it count toward their lifetime revenue
            client_id: label === 'client' && clientId ? clientId : null,
          })
        : await supabase.from('expenses').insert({
            category: label, memo: memo || label, amount: n, spent_on: date, account,
          })
    if (error) {
      setError(error.message)
      return
    }
    setAmount('')
    setMemo('')
    setAccountPicked(false)
    setAccount(kind === 'income' ? incomeAccount(label) : expenseAccount(label))
    load()
  }

  async function remove(entry: Entry) {
    if (!confirm(`Delete this ${entry.kind}?`)) return
    await supabase.from(entry.kind === 'income' ? 'income' : 'expenses').delete().eq('id', entry.id)
    load()
  }

  // Derived values: calculated from entries, never stored separately
  const earned = entries.filter((e) => e.kind === 'income').reduce((sum, e) => sum + e.amount, 0)
  const spent = entries.filter((e) => e.kind === 'expense').reduce((sum, e) => sum + e.amount, 0)
  const pct = Math.min(100, Math.round((earned / (target || 1)) * 100))

  const stats = [
    { title: 'Earned', value: earned, color: 'text-emerald-400' },
    { title: 'Spent', value: spent, color: 'text-zinc-100' },
    { title: 'Net', value: earned - spent, color: earned - spent >= 0 ? 'text-zinc-100' : 'text-red-400' },
  ]

  return (
    <div className="space-y-4">
      <PageHeader title="Money" subtitle={name} />

      <AccountsCard version={version} />

      <section className={cx(surface, 'space-y-4 p-4 sm:p-5')}>
        <div className="grid grid-cols-3 gap-3">
          {stats.map((s) => (
            <div key={s.title}>
              <p className="text-xs text-zinc-500">{s.title}</p>
              <p className={cx('text-lg font-semibold tracking-tight tabular-nums sm:text-xl', s.color)}>{money(s.value)}</p>
            </div>
          ))}
        </div>
        <div className="space-y-1.5">
          <Progress pct={pct} />
          <div className="flex justify-between text-xs text-zinc-500">
            <span>Toward {money(target)} target</span>
            <span className="tabular-nums">{pct}%</span>
          </div>
        </div>
      </section>

      <form onSubmit={add} className={cx(surface, 'space-y-3 p-4 sm:p-5')}>
        <Segmented options={KINDS} value={kind} onChange={switchKind} />
        <div className="grid grid-cols-2 gap-2">
          <Input
            type="number" inputMode="decimal" step="0.01" placeholder="Amount"
            value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount"
          />
          <Select value={label} onChange={(e) => pickLabel(kind, e.target.value)} aria-label="Category">
            {(kind === 'income' ? INCOME_SOURCES : EXPENSE_CATEGORIES).map((o) => (
              <option key={o} value={o}>{nice(o)}</option>
            ))}
          </Select>
          <Input placeholder="Note (optional)" value={memo} onChange={(e) => setMemo(e.target.value)} aria-label="Note" />
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
          {kind === 'income' && label === 'client' && (
            <Select value={clientId} onChange={(e) => setClientId(e.target.value)} aria-label="Client" className="col-span-2">
              <option value="">Which client? (optional)</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-zinc-400">{kind === 'income' ? 'Into' : 'Paid from'}</span>
          <Segmented
            options={ACCOUNTS}
            value={account}
            onChange={(a) => {
              setAccount(a)
              setAccountPicked(true)
            }}
          />
        </div>
        {error && <ErrorText>{error}</ErrorText>}
        <Button variant="primary" className="w-full">
          Add {kind}
        </Button>
      </form>

      <section className="space-y-2 pt-2">
        <SectionTitle>This month</SectionTitle>
        {entries.length === 0 ? (
          <Muted>Nothing logged this month yet.</Muted>
        ) : (
          <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
            {entries.map((e) => {
              // Expenses without a note store the category as the memo
              const note = e.memo && e.memo !== e.label ? e.memo : null
              return (
              <li key={e.kind + e.id} className="flex items-center gap-3 py-2.5 pr-2 pl-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-zinc-100">{note ?? nice(e.label)}</p>
                  <p className="text-xs text-zinc-500">
                    {dayMonth(e.date)}{note && `, ${nice(e.label).toLowerCase()}`}{e.account && `, ${e.account}`}
                  </p>
                </div>
                <span className={cx('text-sm font-medium tabular-nums', e.kind === 'income' ? 'text-emerald-400' : 'text-zinc-300')}>
                  {e.kind === 'income' ? '+' : '−'}{money(e.amount)}
                </span>
                <IconButton label={`Delete ${e.kind}`} danger onClick={() => remove(e)}>
                  <X className="size-4" />
                </IconButton>
              </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
