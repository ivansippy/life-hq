import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { money, localDate } from '../lib/format'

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
const STATUS_STYLE = {
  todo: 'bg-zinc-800 text-zinc-300',
  drafted: 'bg-amber-500/20 text-amber-300',
  done: 'bg-emerald-500/20 text-emerald-300',
}

const input = 'rounded-lg bg-zinc-950 border border-zinc-800 px-2 py-1 text-sm'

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
    <section className="rounded-xl bg-zinc-900 p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <h2 className="font-semibold">{sponsor.name}</h2>
          <p className="text-sm text-zinc-400">
            {sponsor.support_type}{value && ` · ${value}`}
          </p>
          {daysLeft !== null && (
            <p className={`text-xs ${daysLeft <= 30 ? 'text-amber-400' : 'text-zinc-500'}`}>
              {daysLeft < 0 ? 'Contract ended' : `Contract ends in ${daysLeft} days`}
            </p>
          )}
        </div>
        <button onClick={removeSponsor} className="text-xs text-zinc-600 hover:text-red-400">
          Delete
        </button>
      </div>

      <ul className="space-y-1">
        {sponsor.deliverables.map((d) => {
          const overdue = d.due_date && d.due_date < today && d.status !== 'done'
          return (
            <li key={d.id} className="flex items-center gap-2 text-sm">
              <button
                onClick={() => cycle(d)}
                className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[d.status]}`}
              >
                {d.status}
              </button>
              <span className="flex-1 truncate">
                {d.type}{d.notes && <span className="text-zinc-500"> · {d.notes}</span>}
              </span>
              {d.due_date && (
                <span className={overdue ? 'text-red-400' : 'text-zinc-500'}>{d.due_date}</span>
              )}
              <button onClick={() => removeDeliverable(d)} aria-label="Delete" className="text-zinc-600 hover:text-red-400">
                ×
              </button>
            </li>
          )
        })}
        {sponsor.deliverables.length === 0 && <p className="text-sm text-zinc-500">No deliverables yet.</p>}
      </ul>

      <form onSubmit={addDeliverable} className="flex flex-wrap gap-2">
        <select value={type} onChange={(e) => setType(e.target.value)} className={input}>
          {TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={input} />
        <input placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} className={`${input} flex-1 min-w-24`} />
        <button className="rounded-lg bg-zinc-800 px-3 py-1 text-sm">Add</button>
      </form>
    </section>
  )
}