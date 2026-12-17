import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/format'
import { monthRange, daysBetween } from '../lib/dates'
import { MONTHLY_TARGET } from '../lib/config'
import Card from './Card'
import { ErrorText, Muted, Progress } from './ui'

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
  const daysLeft = daysBetween(today, end)

  return (
    <Card title="Money this month" to="/money">
      {error ? (
        <ErrorText>{error}</ErrorText>
      ) : earned == null ? (
        <Muted>Loading…</Muted>
      ) : (
        <>
          <p className="text-2xl font-semibold tracking-tight tabular-nums">
            {money(earned)}
            <span className="ml-1.5 text-sm font-normal text-zinc-500">of {money(MONTHLY_TARGET)}</span>
          </p>
          <Progress pct={pct} />
          <p className="text-xs text-zinc-500">
            {money(Math.max(0, MONTHLY_TARGET - earned))} to go, {daysLeft} day{daysLeft === 1 ? '' : 's'} left
          </p>
        </>
      )}
    </Card>
  )
}
