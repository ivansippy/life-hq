import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { money, localDate } from '../lib/format'

export type TripExpense = {
  id: string
  memo: string
  category: string
  amount: number
  spent_on: string
}

export type Trip = {
  id: string
  name: string
  destination: string | null
  start_date: string
  end_date: string
  budget: number | null
  notes: string | null
  expenses: TripExpense[]
}

const CATEGORIES = ['lodging', 'travel', 'food', 'entry_fees', 'equipment', 'other']
const input = 'rounded-lg bg-zinc-950 border border-zinc-800 px-2 py-1 text-sm'

export default function TripCard({ trip, onChange }: { trip: Trip; onChange: () => void }) {
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('lodging')
  const [memo, setMemo] = useState('')
  const [error, setError] = useState('')

  async function addExpense(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const n = Number(amount)
    if (!(n > 0)) return setError('Enter an amount above $0')
    const { error } = await supabase.from('expenses').insert({
      trip_id: trip.id, category, memo: memo || category, amount: n, spent_on: localDate(),
    })
    if (error) return setError(error.message)
    setAmount('')
    setMemo('')
    onChange()
  }

  async function removeExpense(id: string) {
    if (!confirm('Delete this expense?')) return
    await supabase.from('expenses').delete().eq('id', id)
    onChange()
  }

  async function removeTrip() {
    if (!confirm(`Delete ${trip.name}? Its expenses stay on the Money page.`)) return
    await supabase.from('trips').delete().eq('id', trip.id)
    onChange()
  }

  const total = trip.expenses.reduce((sum, x) => sum + Number(x.amount), 0)
  const budget = trip.budget != null ? Number(trip.budget) : null
  const pct = budget ? Math.min(100, Math.round((total / budget) * 100)) : 0
  const over = budget != null && total > budget

  const today = localDate()
  const daysOut = Math.round(
    (new Date(trip.start_date).getTime() - new Date(today).getTime()) / 86_400_000,
  )
  const dates = trip.start_date === trip.end_date ? trip.start_date : `${trip.start_date} → ${trip.end_date}`

  return (
    <section className="rounded-xl bg-zinc-900 p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <h2 className="font-semibold">{trip.name}</h2>
          <p className="text-sm text-zinc-400">
            {trip.destination && `${trip.destination} · `}{dates}
          </p>
          {daysOut > 0 && <p className="text-xs text-zinc-500">In {daysOut} days</p>}
        </div>
        <div className="text-right">
          <p className={`font-semibold ${over ? 'text-red-400' : ''}`}>{money(total)}</p>
          {budget != null && <p className="text-xs text-zinc-500">of {money(budget)}</p>}
        </div>
      </div>

      {budget != null && (
        <div className="h-1.5 rounded-full bg-zinc-950 overflow-hidden">
          <div className={`h-full ${over ? 'bg-red-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
        </div>
      )}

      <ul className="space-y-1">
        {trip.expenses.map((x) => (
          <li key={x.id} className="flex items-center gap-2 text-sm">
            <span className="flex-1 truncate">
              {x.memo}
              <span className="text-zinc-500"> · {x.category.replace('_', ' ')}</span>
            </span>
            <span>{money(Number(x.amount))}</span>
            <button onClick={() => removeExpense(x.id)} aria-label="Delete" className="text-zinc-600 hover:text-red-400">
              ×
            </button>
          </li>
        ))}
      </ul>

      <form onSubmit={addExpense} className="flex flex-wrap gap-2">
        <input
          type="number" inputMode="decimal" step="0.01" placeholder="$"
          value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} w-20`}
        />
        <select value={category} onChange={(e) => setCategory(e.target.value)} className={input}>
          {CATEGORIES.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
        </select>
        <input placeholder="What for?" value={memo} onChange={(e) => setMemo(e.target.value)} className={`${input} flex-1 min-w-24`} />
        <button className="rounded-lg bg-zinc-800 px-3 py-1 text-sm">Add</button>
      </form>
      {error && <p className="text-red-400 text-sm">{error}</p>}

      <button onClick={removeTrip} className="text-xs text-zinc-600 hover:text-red-400">
        Delete trip
      </button>
    </section>
  )
}