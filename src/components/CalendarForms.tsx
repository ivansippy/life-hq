// Small inline forms used on the Calendar page: a day's work hours, adding a task, editing a task.
import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { cx, surface } from '../lib/styles'
import { Button, Checkbox, ErrorText, IconButton, Input, Select } from './ui'

type Area = 'racing' | 'work'

/** "1.5" → 90, or null when blank. NaN means it couldn't be read. */
function toMinutes(h: string) {
  if (!h.trim()) return null
  const n = Number(h)
  return Number.isFinite(n) && n >= 0 && n <= 24 ? Math.round(n * 60) : NaN
}

const toHours = (min: number | null | undefined) => (min == null ? '' : String(+(min / 60).toFixed(2)))

const panel = cx(surface, 'space-y-3 p-4')

/** Set how many hours of work fit on one day, or go back to the weekday/weekend default */
export function DayHoursForm({
  date,
  current,
  defaultMinutes,
  onSaved,
  onCancel,
}: {
  date: string
  current: { minutes: number; note: string | null } | null
  defaultMinutes: number
  onSaved: () => void
  onCancel: () => void
}) {
  const [hrs, setHrs] = useState(toHours(current?.minutes ?? defaultMinutes))
  const [note, setNote] = useState(current?.note ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const minutes = toMinutes(hrs)
    if (minutes === null || Number.isNaN(minutes)) return setError('Hours must be between 0 and 24')
    setBusy(true)
    // One row per day: insert it, or update it if this day already has one
    const { error } = await supabase
      .from('day_hours')
      .upsert({ date, minutes, note: note.trim() || null, updated_at: new Date().toISOString() }, { onConflict: 'user_id,date' })
    setBusy(false)
    if (error) return setError(error.message)
    onSaved()
  }

  async function reset() {
    setBusy(true)
    const { error } = await supabase.from('day_hours').delete().eq('date', date)
    setBusy(false)
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <form onSubmit={save} className={panel}>
      <p className="text-sm text-zinc-400">
        Work hours for this day. Default is {toHours(defaultMinutes)}h. Hard training days and races still cut this down.
      </p>
      <div className="flex flex-wrap gap-2">
        <Input
          type="number"
          inputMode="decimal"
          step="0.25"
          min="0"
          max="24"
          value={hrs}
          onChange={(e) => setHrs(e.target.value)}
          aria-label="Hours"
          className="w-24"
        />
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Why, e.g. travelling"
          className="min-w-0 flex-1"
        />
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={busy}>Save and replan</Button>
        {current && (
          <Button size="sm" type="button" onClick={reset} disabled={busy}>Use default</Button>
        )}
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

/** Add a task on a given day. It's pinned so the planner leaves it where you put it. */
export function AddTaskForm({ date, onSaved, onCancel }: { date: string; onSaved: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState('')
  const [area, setArea] = useState<Area>('work')
  const [hrs, setHrs] = useState('')
  const [error, setError] = useState('')

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const est = toMinutes(hrs)
    if (!title.trim()) return setError('Give it a title')
    if (Number.isNaN(est)) return setError('Hours must be between 0 and 24')
    const { error } = await supabase
      .from('tasks')
      .insert({ title: title.trim(), area, scheduled_for: date, est_minutes: est, pinned: true })
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <form onSubmit={add} className={panel}>
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing" className="w-full" autoFocus />
      <div className="flex flex-wrap gap-2">
        <Select value={area} onChange={(e) => setArea(e.target.value as Area)}>
          <option value="work">Work</option>
          <option value="racing">Racing</option>
        </Select>
        <Input
          type="number"
          inputMode="decimal"
          step="0.25"
          min="0"
          value={hrs}
          onChange={(e) => setHrs(e.target.value)}
          placeholder="Hours"
          aria-label="Estimated hours"
          className="w-24"
        />
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex gap-2">
        <Button size="sm" variant="primary" disabled={!title.trim()}>Add</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

export type EditableTask = {
  id: string
  title: string
  est_minutes: number | null
  scheduled_for: string | null
  pinned: boolean
}

/** Change a task's title, day or estimate, or delete it */
export function TaskEditForm({ task, onSaved, onCancel }: { task: EditableTask; onSaved: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState(task.title)
  const [date, setDate] = useState(task.scheduled_for ?? '')
  const [hrs, setHrs] = useState(toHours(task.est_minutes))
  const [pinned, setPinned] = useState(task.pinned)
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const est = toMinutes(hrs)
    if (!title.trim()) return setError('Give it a title')
    if (Number.isNaN(est)) return setError('Hours must be between 0 and 24')
    const { error } = await supabase
      .from('tasks')
      .update({ title: title.trim(), scheduled_for: date || null, est_minutes: est, pinned })
      .eq('id', task.id)
    if (error) return setError(error.message)
    onSaved()
  }

  async function remove() {
    const { error } = await supabase.from('tasks').delete().eq('id', task.id)
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <form onSubmit={save} className="space-y-3 px-4 pb-4">
      <Input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full" aria-label="Title" />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="date"
          value={date}
          onChange={(e) => {
            setDate(e.target.value)
            setPinned(true) // you picked the day, so the planner shouldn't move it
          }}
          aria-label="Day"
        />
        <Input
          type="number"
          inputMode="decimal"
          step="0.25"
          min="0"
          value={hrs}
          onChange={(e) => setHrs(e.target.value)}
          placeholder="Hours"
          aria-label="Estimated hours"
          className="w-24"
        />
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-400">
        <Checkbox checked={pinned} onChange={() => setPinned((p) => !p)} />
        Keep on this day (the planner won't move it)
      </label>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="primary">Save</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <IconButton label="Delete task" danger onClick={remove} className="ml-auto">
          <Trash2 className="size-4" />
        </IconButton>
      </div>
    </form>
  )
}
