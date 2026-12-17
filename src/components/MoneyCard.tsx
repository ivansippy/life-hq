import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/format'
import { monthRange, daysBetween } from '../lib/dates'
import { MONTHLY_TARGET } from '../lib/config'
import Card from './Card'

export default function MoneyCard({ today }: { today: string }) {
  const [earned, setEarned] = useState<number | null>(null)
  const [error, setError] = useState('')
  const { start, end } = monthRange(today)

  useEffect(() => {
    supabase
      .from('income')
      .select('amount')
      .gte('received_on', start)
      .lt('received_on', end)
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setEarned(data.reduce((sum, r) => sum + Number(r.amount), 0))
      })
  }, [start, end])

  const pct = earned == null ? 0 : Math.min(100, Math.round((earned / MONTHLY_TARGET) * 100))

  return (
    <Card title="Money" to="/money">
      {error ? (
        <p className="text-sm text-red-400">{error}</p>
      ) : earned == null ? (
        <p className="text-sm text-zinc-500">Loading…</p>
      ) : (
        <>
          <p className="text-lg font-semibold">
            {money(earned)} <span className="text-sm font-normal text-zinc-500">of {money(MONTHLY_TARGET)}</span>
          </p>
          <div className="h-1.5 rounded-full bg-zinc-950 overflow-hidden">
            <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-zinc-500">
            {money(Math.max(0, MONTHLY_TARGET - earned))} to go · {daysBetween(today, end)} days left
          </p>
        </>
      )}
    </Card>
  )
}