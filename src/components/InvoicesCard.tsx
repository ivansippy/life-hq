import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/format'
import { addDays, daysBetween } from '../lib/dates'
import Card from './Card'
import { Badge, ErrorText } from './ui'

type Row = { id: string; number: string; amount: number; due_date: string; status: string; clients: { name: string } | null }

/** Overdue invoices, ones due this week, and drafts waiting to go out. Hidden when there is nothing. */
export default function InvoicesCard({ today }: { today: string }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase
      .from('invoices')
      .select('id, number, amount, due_date, status, clients ( name )')
      .or(`status.eq.overdue,status.eq.draft,and(status.eq.sent,due_date.lte.${addDays(today, 7)})`)
      .order('due_date')
      .then(({ data, error }) => (error ? setError(error.message) : setRows(data as unknown as Row[])))
  }, [today])

  if (error) return <ErrorText>{error}</ErrorText>
  if (!rows || rows.length === 0) return null

  const order = { overdue: 0, sent: 1, draft: 2 } as Record<string, number>
  const sorted = [...rows].sort((a, b) => order[a.status] - order[b.status])

  function tag(r: Row) {
    const d = daysBetween(today, r.due_date)
    if (r.status === 'overdue') return <Badge tone="red">{-d}d overdue</Badge>
    if (r.status === 'draft') return <Badge>Draft, send it</Badge>
    return d === 0 ? <Badge tone="amber">Due today</Badge> : <span className="text-xs text-zinc-500 tabular-nums">due in {d}d</span>
  }

  return (
    <Card title="Invoices" to="/work?tab=invoices">
      <ul className="-mx-1 divide-y divide-white/[0.04]">
        {sorted.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-1 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate">
              {r.clients?.name ?? 'Client'} <span className="text-zinc-500">{r.number}</span>
            </span>
            {tag(r)}
            <span className="text-zinc-300 tabular-nums">{money(Number(r.amount))}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
