import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { addDays, daysBetween } from '../lib/dates'
import Card from './Card'

type Due = {
  id: string
  type: string
  due_date: string
  sponsors: { name: string } | null
}

export default function DeliverablesCard({ today }: { today: string }) {
  const [items, setItems] = useState<Due[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase
      .from('deliverables')
      .select('id, type, due_date, sponsors ( name )')
      .neq('status', 'done')
      .not('due_date', 'is', null)
      .lte('due_date', addDays(today, 7))
      .order('due_date')
      .then(({ data, error }) => (error ? setError(error.message) : setItems(data as unknown as Due[])))
  }, [today])

  function dueLabel(date: string) {
    const d = daysBetween(today, date)
    if (d < 0) return { text: `${-d}d late`, color: 'text-red-400' }
    if (d === 0) return { text: 'today', color: 'text-amber-400' }
    return { text: `in ${d}d`, color: 'text-zinc-500' }
  }

  return (
    <Card title="Sponsor deliverables" to="/sponsors">
      {error && <p className="text-sm text-red-400">{error}</p>}
      {items === null && !error && <p className="text-sm text-zinc-500">Loading…</p>}
      {items?.length === 0 && <p className="text-sm text-zinc-500">Nothing due this week.</p>}
      <ul className="space-y-1">
        {items?.map((d) => {
          const label = dueLabel(d.due_date)
          return (
            <li key={d.id} className="flex gap-2 text-sm">
              <span className="flex-1 truncate">
                {d.sponsors?.name ?? 'Sponsor'} <span className="text-zinc-500">· {d.type}</span>
              </span>
              <span className={label.color}>{label.text}</span>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}