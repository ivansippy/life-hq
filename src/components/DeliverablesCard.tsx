import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { addDays, daysBetween } from '../lib/dates'
import { label } from '../lib/styles'
import Card from './Card'
import { Badge, ErrorText, Muted } from './ui'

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

  function due(date: string) {
    const d = daysBetween(today, date)
    if (d < 0) return <Badge tone="red">{-d}d late</Badge>
    if (d === 0) return <Badge tone="amber">Today</Badge>
    return <span className="text-xs text-zinc-500 tabular-nums">in {d}d</span>
  }

  return (
    <Card title="Sponsor deliverables" to="/sponsors">
      {error && <ErrorText>{error}</ErrorText>}
      {items === null && !error && <Muted>Loading…</Muted>}
      {items?.length === 0 && <Muted>Nothing due this week.</Muted>}
      {items && items.length > 0 && (
        <ul className="space-y-2">
          {items.map((d) => (
            <li key={d.id} className="flex items-center gap-3 text-sm">
              <span className="min-w-0 flex-1 truncate">
                <span className="text-zinc-100">{d.sponsors?.name ?? 'Sponsor'}</span>
                <span className="ml-2 text-zinc-500">{label(d.type)}</span>
              </span>
              {due(d.due_date)}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
