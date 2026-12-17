import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/format'
import { daysBetween } from '../lib/dates'
import Card from './Card'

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

  if (trip === undefined) return <Card title="Next trip"><p className="text-sm text-zinc-500">Loading…</p></Card>
  if (trip === null) return <Card title="Next trip" to="/trips"><p className="text-sm text-zinc-500">No upcoming trips.</p></Card>

  const spent = trip.expenses.reduce((sum, x) => sum + Number(x.amount), 0)
  const days = daysBetween(today, trip.start_date)

  return (
    <Card title="Next trip" to="/trips">
      <p className="font-semibold">{trip.name}</p>
      <p className="text-sm text-zinc-400">
        {trip.destination && `${trip.destination} · `}
        {days > 0 ? `in ${days} day${days === 1 ? '' : 's'}` : 'happening now'}
      </p>
      <p className="text-xs text-zinc-500">
        {money(spent)} spent{trip.budget != null && ` of ${money(Number(trip.budget))}`}
      </p>
    </Card>
  )
}