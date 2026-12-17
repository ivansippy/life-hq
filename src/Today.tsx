import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import WorkoutCard from './WorkoutCard'

type Task = { id: string; title: string; area: 'racing' | 'work'; done: boolean }

// Local date as YYYY-MM-DD. toISOString() would use UTC, which is
// already "tomorrow" after 5pm in Colorado.
const today = new Date().toLocaleDateString('en-CA')

export default function Today() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [title, setTitle] = useState('')
  const [area, setArea] = useState<'racing' | 'work'>('work')

  async function load() {
    const { data, error } = await supabase
      .from('tasks')
      .select('id, title, area, done')
      .eq('scheduled_for', today)
      .order('created_at')
    if (error) console.error(error)
    else setTasks(data)
  }

  useEffect(() => { load() }, [])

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
    <main className="min-h-screen bg-zinc-950 text-zinc-100 p-6">
      <div className="max-w-xl mx-auto space-y-6">
        <header className="flex items-baseline justify-between">
          <h1 className="text-2xl font-semibold">Today</h1>
          <button onClick={() => supabase.auth.signOut()} className="text-sm text-zinc-500">
            Sign out
          </button>
          <WorkoutCard date={today} />
        </header>

        <form onSubmit={add} className="flex gap-2">
          <input
            value={title} onChange={(e) => setTitle(e.target.value)}
            placeholder="Add a to-do"
            className="flex-1 rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2"
          />
          <select
            value={area} onChange={(e) => setArea(e.target.value as 'racing' | 'work')}
            className="rounded-lg bg-zinc-900 border border-zinc-800 px-2"
          >
            <option value="work">Work</option>
            <option value="racing">Racing</option>
          </select>
        </form>

        {(['racing', 'work'] as const).map((a) => (
          <section key={a}>
            <h2 className="text-sm uppercase tracking-wide text-zinc-500 mb-2">{a}</h2>
            <ul className="space-y-1">
              {tasks.filter((t) => t.area === a).map((t) => (
                <li key={t.id}>
                  <label className="flex items-center gap-3 rounded-lg bg-zinc-900 px-3 py-2 cursor-pointer">
                    <input type="checkbox" checked={t.done} onChange={() => toggle(t)} />
                    <span className={t.done ? 'line-through text-zinc-500' : ''}>{t.title}</span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  )
}