import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/format'
import { shortDate, daysBetween } from '../lib/dates'
import { useToday } from '../lib/useToday'
import PlanWithClaude from './PlanWithClaude'

export type ProjectTask = {
  id: string
  title: string
  est_minutes: number | null
  due_date: string | null
  scheduled_for: string | null
  done: boolean
  at_risk: boolean
}

export type Project = {
  id: string
  name: string
  deadline: string | null
  quoted_amount: number | null
  clients: { name: string } | null
  tasks: ProjectTask[]
}

const hrs = (min: number) => `${+(min / 60).toFixed(2)}h`
const input = 'rounded-lg bg-zinc-950 border border-zinc-800 px-2 py-1 text-sm'

export default function ProjectCard({ project, onChange }: { project: Project; onChange: () => void }) {
  const today = useToday()
  const [title, setTitle] = useState('')
  const [est, setEst] = useState('1')
  const [due, setDue] = useState('')
  const [error, setError] = useState('')
  const [planning, setPlanning] = useState(false)

  async function addTask(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const minutes = Math.round(Number(est) * 60)
    if (!title.trim()) return setError('Task needs a title')
    if (!(minutes > 0)) return setError('Estimate must be above 0')
    const { error } = await supabase.from('tasks').insert({
      title,
      area: 'work',
      project_id: project.id,
      est_minutes: minutes,
      due_date: due || project.deadline,
    })
    if (error) return setError(error.message)
    setTitle('')
    setEst('1')
    setDue('')
    onChange()
  }

  async function toggle(t: ProjectTask) {
    await supabase.from('tasks').update({ done: !t.done }).eq('id', t.id)
    onChange()
  }

  async function removeTask(t: ProjectTask) {
    if (!confirm(`Delete "${t.title}"?`)) return
    await supabase.from('tasks').delete().eq('id', t.id)
    onChange()
  }

  async function complete() {
    if (!confirm(`Mark ${project.name} as done?`)) return
    await supabase.from('projects').update({ status: 'done' }).eq('id', project.id)
    onChange()
  }

  const open = project.tasks.filter((t) => !t.done)
  const remaining = open.reduce((sum, t) => sum + (t.est_minutes ?? 0), 0)
  const daysLeft = project.deadline ? daysBetween(today, project.deadline) : null

  return (
    <section className="rounded-xl bg-zinc-900 p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <h2 className="font-semibold">{project.name}</h2>
          <p className="text-sm text-zinc-400">
            {project.clients?.name ?? 'No client'}
            {project.quoted_amount != null && ` · ${money(Number(project.quoted_amount))}`}
          </p>
          <p className="text-xs text-zinc-500">
            {hrs(remaining)} left
            {daysLeft !== null && (
              <span className={daysLeft < 0 ? 'text-red-400' : daysLeft <= 3 ? 'text-amber-400' : ''}>
                {' · '}
                {daysLeft < 0 ? `${-daysLeft}d past deadline` : `due in ${daysLeft}d`}
              </span>
            )}
          </p>
        </div>
        <button onClick={complete} className="text-xs text-zinc-500 hover:text-emerald-400">
          Complete
        </button>
      </div>
            {planning ? (
  <PlanWithClaude
    project={project}
    onDone={() => { setPlanning(false); onChange() }}
    onCancel={() => setPlanning(false)}
  />
) : (
  <button onClick={() => setPlanning(true)} className="text-sm text-emerald-400">
    Plan with Claude
  </button>
)}
      <ul className="space-y-1">
        {project.tasks.map((t) => (
          <li key={t.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={t.done} onChange={() => toggle(t)} />
            <span className={`flex-1 truncate ${t.done ? 'line-through text-zinc-500' : ''}`}>{t.title}</span>
            {t.at_risk && !t.done && <span className="text-xs text-amber-400">at risk</span>}
            {t.est_minutes != null && <span className="text-zinc-500">{hrs(t.est_minutes)}</span>}
            {t.scheduled_for && !t.done && (
              <span className="text-xs text-zinc-400">→ {shortDate(t.scheduled_for)}</span>
            )}
            <button onClick={() => removeTask(t)} aria-label="Delete" className="text-zinc-600 hover:text-red-400">
              ×
            </button>
          </li>
        ))}
        {project.tasks.length === 0 && <p className="text-sm text-zinc-500">Break this project into tasks.</p>}
      </ul>

      <form onSubmit={addTask} className="flex flex-wrap gap-2">
        <input
          placeholder="Task" value={title} onChange={(e) => setTitle(e.target.value)}
          className={`${input} flex-1 min-w-32`}
        />
        <label className="flex items-center gap-1 text-sm text-zinc-500">
          <input
            type="number" inputMode="decimal" step="0.25" min="0.25" value={est}
            onChange={(e) => setEst(e.target.value)} className={`${input} w-16`}
          />
          h
        </label>
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={input} title="Due (defaults to project deadline)" />
        <button className="rounded-lg bg-zinc-800 px-3 py-1 text-sm">Add</button>
      </form>
      {error && <p className="text-red-400 text-sm">{error}</p>}
    </section>
  )
}