import { useState } from 'react'
import { X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { money, localDate } from '../lib/format'
import { dayMonth } from '../lib/dates'
import { cx, label, surface } from '../lib/styles'
import { Button, ErrorText, IconButton, Input, Progress, Select } from './ui'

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
      account: 'racing', // trips are race travel, paid from the racing account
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
  const dates =
    trip.start_date === trip.end_date
      ? dayMonth(trip.start_date)
      : `${dayMonth(trip.start_date)} to ${dayMonth(trip.end_date)}`

  return (
    <section className={cx(surface, 'space-y-4 p-4 sm:p-5')}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="font-semibold text-zinc-50">{trip.name}</h2>
          <p className="text-sm text-zinc-400">
            {[trip.destination, dates].filter(Boolean).join(', ')}
          </p>
          {daysOut > 0 && <p className="text-xs text-zinc-500">In {daysOut} days</p>}
        </div>
        <div className="text-right">
          <p className={cx('font-semibold tabular-nums', over && 'text-red-400')}>{money(total)}</p>
          {budget != null && <p className="text-xs text-zinc-500 tabular-nums">of {money(budget)}</p>}
        </div>
      </div>

      {budget != null && <Progress pct={pct} tone={over ? 'red' : 'green'} />}

      {trip.expenses.length > 0 && (
        <ul className="-mx-1 divide-y divide-white/[0.04]">
          {trip.expenses.map((x) => (
            <li key={x.id} className="flex items-center gap-3 px-1 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {x.memo && x.memo !== x.category ? (
                  <>
                    {x.memo}
                    <span className="ml-2 text-zinc-500">{label(x.category).toLowerCase()}</span>
                  </>
                ) : (
                  label(x.category)
                )}
              </span>
              <span className="tabular-nums">{money(Number(x.amount))}</span>
              <IconButton label="Delete expense" danger onClick={() => removeExpense(x.id)} className="-my-1">
                <X className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={addExpense} className="flex flex-wrap gap-2">
        <Input
          type="number" inputMode="decimal" step="0.01" placeholder="$"
          value={amount} onChange={(e) => setAmount(e.target.value)} className="w-24" aria-label="Amount"
        />
        <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          {CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
        </Select>
        <Input placeholder="What for?" value={memo} onChange={(e) => setMemo(e.target.value)} className="min-w-24 flex-1" />
        <Button>Add</Button>
      </form>
      {error && <ErrorText>{error}</ErrorText>}

      <Button variant="danger" size="sm" onClick={removeTrip} className="-ml-3">
        Delete trip
      </Button>
    </section>
  )
}
