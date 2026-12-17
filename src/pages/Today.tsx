import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import WorkoutCard from '../components/WorkoutCard'
import { useToday } from '../lib/useToday'
import MoneyCard from '../components/MoneyCard'
import NextTripCard from '../components/NextTripCard'
import DeliverablesCard from '../components/DeliverablesCard'

type Task = {
  id: string
  title: string
  area: 'racing' | 'work'
  done: boolean
}

export default function Today() {
  const today = useToday()
  const [tasks, setTasks] = useState<Task[]>([])
  const [title, setTitle] = useState('')
  const [area, setArea] = useState<'racing' | 'work'>('work')

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('tasks')
      .select('id, title, area, done')
      .eq('scheduled_for', today)
      .order('created_at')
    if (error) console.error(error)
    else setTasks(data)
  }, [today])

  useEffect(() => {
    load()
  }, [load])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    await supabase.from('tasks').insert({ title, area, scheduled_for: today })
    setTitle('')
    load()
  }

  async function toggle(t: Task) {
    await supabase.from('tasks').update({ done: !t.done }).eq('id', t.id)
    load()
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Today</h1>

      <WorkoutCard date={today} />
<div className="grid gap-3 sm:grid-cols-2">
  <MoneyCard today={today} />
  <NextTripCard today={today} />
</div>
<DeliverablesCard today={today} />

      <form onSubmit={add} className="flex gap-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a to-do"
          className="flex-1 rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2"
        />
        <select
          value={area}
          onChange={(e) => setArea(e.target.value as 'racing' | 'work')}
          className="rounded-lg bg-zinc-900 border border-zinc-800 px-2"
        >
          <option value="work">Work</option>
          <option value="racing">Racing</option>
        </select>
      </form>

      {(['racing', 'work'] as const).map((a) => (
        <section key={a}>
          <h2 className="text-sm uppercase tracking-wide text-zinc-500 mb-2">
            {a}
          </h2>
          <ul className="space-y-1">
            {tasks
              .filter((t) => t.area === a)
              .map((t) => (
                <li key={t.id}>
                  <label className="flex items-center gap-3 rounded-lg bg-zinc-900 px-3 py-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={t.done}
                      onChange={() => toggle(t)}
                    />
                    <span
                      className={t.done ? 'line-through text-zinc-500' : ''}
                    >
                      {t.title}
                    </span>
                  </label>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
