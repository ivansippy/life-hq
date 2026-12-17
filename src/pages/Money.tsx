import { useCallback, useEffect, useState } from 'react'
import { useToday } from '../lib/UseToday'
import { supabase } from '../lib/supabase'
import { money, localDate } from '../lib/format'

const MONTHLY_TARGET = 4000

const INCOME_SOURCES = ['job', 'client', 'sponsor', 'other']
const EXPENSE_CATEGORIES = ['travel', 'lodging', 'food', 'entry_fees', 'equipment', 'other']

type Kind = 'income' | 'expense'
type Entry = {
  id: string
  kind: Kind
  label: string
  memo: string | null
  amount: number
  date: string
}

function monthRange(today: string) {
  const d = new Date(today + 'T00:00')
  return {
    start: localDate(new Date(d.getFullYear(), d.getMonth(), 1)),
    end: localDate(new Date(d.getFullYear(), d.getMonth() + 1, 1)),
    name: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
  }
}

export default function Money() {
  const [entries, setEntries] = useState<Entry[]>([])
  const [kind, setKind] = useState<Kind>('income')
  const [amount, setAmount] = useState('')
  const [label, setLabel] = useState('job')
  const [memo, setMemo] = useState('')
  const [date, setDate] = useState(localDate())
  const [error, setError] = useState('')
  const today = useToday()
  const { start, end, name } = monthRange(today)

  async function load() {
    const [inc, exp] = await Promise.all([
      supabase.from('income').select('id, source_type, memo, amount, received_on')
        .gte('received_on', start).lt('received_on', end),
      supabase.from('expenses').select('id, category, memo, amount, spent_on')
        .gte('spent_on', start).lt('spent_on', end),
    ])
    if (inc.error || exp.error) {
      setError((inc.error ?? exp.error)!.message)
      return
    }
    const all: Entry[] = [
      ...inc.data.map((r) => ({
        id: r.id, kind: 'income' as const, label: r.source_type,
        memo: r.memo, amount: Number(r.amount), date: r.received_on,
      })),
      ...exp.data.map((r) => ({
        id: r.id, kind: 'expense' as const, label: r.category,
        memo: r.memo, amount: Number(r.amount), date: r.spent_on,
      })),
    ]
    all.sort((a, b) => b.date.localeCompare(a.date))
    setEntries(all)
  }

  useEffect(() => { load() }, [])

  function switchKind(k: Kind) {
    setKind(k)
    setLabel(k === 'income' ? 'job' : 'travel')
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
            source_type: label, memo: memo || null, amount: n, received_on: date,
          })
        : await supabase.from('expenses').insert({
            category: label, memo: memo || label, amount: n, spent_on: date,
          })
    if (error) {
      setError(error.message)
      return
    }
    setAmount('')
    setMemo('')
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
  const pct = Math.min(100, Math.round((earned / MONTHLY_TARGET) * 100))

  const input = 'rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2'

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Money · {name}</h1>

      <div className="grid grid-cols-3 gap-3">
        {[
          ['Earned', earned, 'text-emerald-400'],
          ['Spent', spent, 'text-red-400'],
          ['Net', earned - spent, earned - spent >= 0 ? 'text-zinc-100' : 'text-red-400'],
        ].map(([title, value, color]) => (
          <div key={title as string} className="rounded-xl bg-zinc-900 p-3">
            <p className="text-xs text-zinc-500">{title}</p>
            <p className={`text-lg font-semibold ${color}`}>{money(value as number)}</p>
          </div>
        ))}
      </div>

      <div>
        <div className="flex justify-between text-sm text-zinc-400 mb-1">
          <span>Toward {money(MONTHLY_TARGET)} target</span>
          <span>{pct}%</span>
        </div>
        <div className="h-2 rounded-full bg-zinc-900 overflow-hidden">
          <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <form onSubmit={add} className="rounded-xl bg-zinc-900/50 border border-zinc-900 p-4 space-y-3">
        <div className="flex gap-2">
          {(['income', 'expense'] as const).map((k) => (
            <button
              key={k} type="button" onClick={() => switchKind(k)}
              className={`rounded-lg px-3 py-1 text-sm capitalize ${
                kind === k ? 'bg-zinc-100 text-zinc-950' : 'bg-zinc-900 text-zinc-400'
              }`}
            >
              {k}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number" inputMode="decimal" step="0.01" placeholder="Amount"
            value={amount} onChange={(e) => setAmount(e.target.value)} className={input}
          />
          <select value={label} onChange={(e) => setLabel(e.target.value)} className={input}>
            {(kind === 'income' ? INCOME_SOURCES : EXPENSE_CATEGORIES).map((o) => (
              <option key={o} value={o}>{o.replace('_', ' ')}</option>
            ))}
          </select>
          <input
            placeholder="Note (optional)" value={memo}
            onChange={(e) => setMemo(e.target.value)} className={input}
          />
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
        </div>
        {error && <p className="text-red-400 text-sm">{error}</p>}
        <button className="w-full rounded-lg bg-emerald-500 text-zinc-950 font-medium py-2">
          Add {kind}
        </button>
      </form>

      <ul className="space-y-1">
        {entries.map((e) => (
          <li key={e.kind + e.id} className="flex items-center gap-3 rounded-lg bg-zinc-900 px-3 py-2">
            <div className="flex-1 min-w-0">
              <p className="truncate">{e.memo || e.label.replace('_', ' ')}</p>
              <p className="text-xs text-zinc-500">{e.date} · {e.label.replace('_', ' ')}</p>
            </div>
            <span className={e.kind === 'income' ? 'text-emerald-400' : 'text-red-400'}>
              {e.kind === 'income' ? '+' : '−'}{money(e.amount)}
            </span>
            <button onClick={() => remove(e)} aria-label="Delete" className="text-zinc-600 hover:text-red-400">
              ×
            </button>
          </li>
        ))}
        {entries.length === 0 && <p className="text-zinc-500 text-sm">Nothing logged this month yet.</p>}
      </ul>
    </div>
  )
}