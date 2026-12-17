import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/format'
import { daysBetween, dayMonth } from '../lib/dates'
import Card from './Card'
import { Muted } from './ui'

type NextTrip = {
  name: string
  destination: string | null
  start_date: string
  budget: number | null
  expenses: { amount: number }[]
}

export default function NextTripCard({ today }: { today: string }) {
  const [trip, setTrip] = useState<NextTrip | null | undefined>(undefined)

  useEffect(() => {
    supabase
      .from('trips')
      .select('name, destination, start_date, budget, expenses ( amount )')
      .gte('end_date', today)
      .order('start_date')
      .limit(1)
      .maybeSingle()
      .then(({ data }) => setTrip(data))
  }, [today])

  if (trip === undefined) return <Card title="Next trip"><Muted>Loading…</Muted></Card>
  if (trip === null) return <Card title="Next trip" to="/trips"><Muted>No upcoming trips.</Muted></Card>

  const spent = trip.expenses.reduce((sum, x) => sum + Number(x.amount), 0)
  const days = daysBetween(today, trip.start_date)

  return (
    <Card title="Next trip" to="/trips">
      <div>
        <p className="font-medium text-zinc-50">{trip.name}</p>
        <p className="text-sm text-zinc-400">
          {[trip.destination, dayMonth(trip.start_date)].filter(Boolean).join(', ')}
        </p>
      </div>
      <p className="text-2xl font-semibold tracking-tight tabular-nums">
        {days > 0 ? (
          <>
            {days}
            <span className="ml-1.5 text-sm font-normal text-zinc-500">day{days === 1 ? '' : 's'} away</span>
          </>
        ) : (
          <span className="text-base text-emerald-400">Happening now</span>
        )}
      </p>
      <p className="text-xs text-zinc-500 tabular-nums">
        {money(spent)} spent{trip.budget != null && ` of ${money(Number(trip.budget))}`}
      </p>
    </Card>
  )
}
