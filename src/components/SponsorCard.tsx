import { useState } from 'react'
import { X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { money, localDate } from '../lib/format'
import { dayMonth } from '../lib/dates'
import { badgeClass, cx, label, surface, type Tone } from '../lib/styles'
import { Badge, Button, IconButton, Input, Select } from './ui'

export type Deliverable = {
  id: string
  type: string
  due_date: string | null
  status: 'todo' | 'drafted' | 'done'
  notes: string | null
}

export type Sponsor = {
  id: string
  name: string
  support_type: 'cash' | 'product' | 'both'
  cash_value: number | null
  product_value: number | null
  contract_end: string | null
  deliverables: Deliverable[]
}

const TYPES = ['post', 'story', 'video', 'appearance', 'report']

// Lookup tables instead of if/else chains
const NEXT_STATUS = { todo: 'drafted', drafted: 'done', done: 'todo' } as const
const STATUS_TONE: Record<Deliverable['status'], Tone> = { todo: 'neutral', drafted: 'amber', done: 'green' }
const STATUS_LABEL = { todo: 'To do', drafted: 'Drafted', done: 'Done' }

export default function SponsorCard({ sponsor, onChange }: { sponsor: Sponsor; onChange: () => void }) {
  const [type, setType] = useState('post')
  const [due, setDue] = useState('')
  const [notes, setNotes] = useState('')
  const today = localDate()

  async function addDeliverable(e: React.FormEvent) {
    e.preventDefault()
    await supabase.from('deliverables').insert({
      sponsor_id: sponsor.id, type, due_date: due || null, notes: notes || null,
    })
    setDue('')
    setNotes('')
    onChange()
  }

  async function cycle(d: Deliverable) {
    await supabase.from('deliverables').update({ status: NEXT_STATUS[d.status] }).eq('id', d.id)
    onChange()
  }

  async function removeDeliverable(d: Deliverable) {
    if (!confirm('Delete this deliverable?')) return
    await supabase.from('deliverables').delete().eq('id', d.id)
    onChange()
  }

  async function removeSponsor() {
    if (!confirm(`Delete ${sponsor.name} and all their deliverables?`)) return
    await supabase.from('sponsors').delete().eq('id', sponsor.id)
    onChange()
  }

  const value = [
    sponsor.cash_value && `${money(Number(sponsor.cash_value))} cash`,
    sponsor.product_value && `${money(Number(sponsor.product_value))} product`,
  ].filter(Boolean).join(' + ')

  const daysLeft = sponsor.contract_end
    ? Math.round((new Date(sponsor.contract_end).getTime() - new Date(today).getTime()) / 86_400_000)
    : null

  return (
    <section className={cx(surface, 'space-y-4 p-4 sm:p-5')}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="font-semibold text-zinc-50">{sponsor.name}</h2>
          <p className="text-sm text-zinc-400">
            {value ? <span className="tabular-nums">{value}</span> : label(sponsor.support_type)}
          </p>
          {daysLeft !== null &&
            (daysLeft < 0 ? (
              <Badge tone="muted">Contract ended</Badge>
            ) : daysLeft <= 30 ? (
              <Badge tone="amber">Contract ends in {daysLeft} days</Badge>
            ) : (
              <p className="text-xs text-zinc-500">Contract ends in {daysLeft} days</p>
            ))}
        </div>
        <Button variant="danger" size="sm" onClick={removeSponsor} className="-mr-2">
          Delete
        </Button>
      </div>

      {sponsor.deliverables.length === 0 ? (
        <p className="text-sm text-zinc-500">No deliverables yet.</p>
      ) : (
        <ul className="-mx-1 divide-y divide-white/[0.04]">
          {sponsor.deliverables.map((d) => {
            const overdue = d.due_date && d.due_date < today && d.status !== 'done'
            return (
              <li key={d.id} className="flex items-center gap-3 px-1 py-2 text-sm">
                <button
                  onClick={() => cycle(d)}
                  title="Tap to change status"
                  className={cx(badgeClass(STATUS_TONE[d.status]), 'w-16 justify-center hover:brightness-125')}
                >
                  {STATUS_LABEL[d.status]}
                </button>
                <span className={cx('min-w-0 flex-1 truncate', d.status === 'done' && 'text-zinc-500')}>
                  {label(d.type)}
                  {d.notes && <span className="ml-2 text-zinc-500">{d.notes}</span>}
                </span>
                {d.due_date &&
                  (overdue ? (
                    <Badge tone="red">{dayMonth(d.due_date)}</Badge>
                  ) : (
                    <span className="text-xs text-zinc-500">{dayMonth(d.due_date)}</span>
                  ))}
                <IconButton label="Delete deliverable" danger onClick={() => removeDeliverable(d)} className="-my-1">
                  <X className="size-4" />
                </IconButton>
              </li>
            )
          })}
        </ul>
      )}

      <form onSubmit={addDeliverable} className="flex flex-wrap gap-2">
        <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
          {TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}
        </Select>
        <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
        <Input placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="min-w-24 flex-1" />
        <Button>Add</Button>
      </form>
    </section>
  )
}
