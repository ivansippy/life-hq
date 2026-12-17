import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useToday } from '../lib/useToday'
import { shortDate } from '../lib/dates'

type PlanTask = { title: string; est_minutes: number; due_date: string }
type Plan = { summary: string; tasks: PlanTask[]; risks: string[]; questions: string[] }

const input = 'rounded-lg bg-zinc-950 border border-zinc-800 px-2 py-1 text-sm'

export default function PlanWithClaude({
  project, onDone, onCancel,
}: {
  project: { id: string; name: string; deadline: string | null }
  onDone: () => void
  onCancel: () => void
}) {
  const today = useToday()
  const [description, setDescription] = useState('')
  const [plan, setPlan] = useState<Plan | null>(null)
  const [tasks, setTasks] = useState<PlanTask[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function generate() {
    setError('')
    setLoading(true)
    const { data, error } = await supabase.functions.invoke<Plan>('plan-project', {
      body: { projectName: project.name, deadline: project.deadline, description, today },
    })
    setLoading(false)
    if (error || !data) return setError(error?.message ?? 'No plan returned')
    setPlan(data)
    setTasks(data.tasks)
  }

  function update(i: number, patch: Partial<PlanTask>) {
    setTasks((ts) => ts.map((t, j) => (j === i ? { ...t, ...patch } : t)))
  }

  async function save() {
    const { error } = await supabase.from('tasks').insert(
      tasks.map((t) => ({
        title: t.title,
        area: 'work',
        project_id: project.id,
        est_minutes: t.est_minutes,
        due_date: t.due_date,
      })),
    )
    if (error) return setError(error.message)
    onDone()
  }

  const totalH = +(tasks.reduce((s, t) => s + t.est_minutes, 0) / 60).toFixed(1)

  return (
    <div className="rounded-lg border border-zinc-800 p-3 space-y-3">
      {!plan ? (
        <>
          <textarea
            rows={5} value={description} onChange={(e) => setDescription(e.target.value)}
            placeholder="What's the project? Pages, features, what the client wants, anything you know…"
            className={`${input} w-full`}
          />
          <div className="flex gap-2">
            <button onClick={generate} disabled={loading} className="flex-1 rounded-lg bg-emerald-500 text-zinc-950 font-medium py-2 disabled:opacity-50">
              {loading ? 'Claude is planning…' : 'Plan it'}
            </button>
            <button onClick={onCancel} className="px-3 text-sm text-zinc-400">Cancel</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-zinc-300">{plan.summary}</p>
          <ul className="space-y-1">
            {tasks.map((t, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 text-sm">
                <input value={t.title} onChange={(e) => update(i, { title: e.target.value })} className={`${input} flex-1 min-w-40`} />
                <input
                  type="number" step="0.25" value={t.est_minutes / 60}
                  onChange={(e) => update(i, { est_minutes: Math.round(Number(e.target.value) * 60) })}
                  className={`${input} w-16`}
                />
                <span className="text-xs text-zinc-500 w-20">{shortDate(t.due_date)}</span>
                <button onClick={() => setTasks((ts) => ts.filter((_, j) => j !== i))} aria-label="Remove" className="text-zinc-600 hover:text-red-400">×</button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-zinc-500">{totalH}h total</p>
          {plan.questions.length > 0 && (
            <div className="text-sm">
              <p className="text-amber-400">Questions to settle</p>
              <ul className="list-disc pl-5 text-zinc-400">{plan.questions.map((q) => <li key={q}>{q}</li>)}</ul>
            </div>
          )}
          {plan.risks.length > 0 && (
            <div className="text-sm">
              <p className="text-red-400">Risks</p>
              <ul className="list-disc pl-5 text-zinc-400">{plan.risks.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          )}
          <div className="flex gap-2">
            <button onClick={save} className="flex-1 rounded-lg bg-emerald-500 text-zinc-950 font-medium py-2">Add {tasks.length} tasks</button>
            <button onClick={() => setPlan(null)} className="px-3 text-sm text-zinc-400">Redo</button>
            <button onClick={onCancel} className="px-3 text-sm text-zinc-400">Cancel</button>
          </div>
        </>
      )}
      {error && <p className="text-sm text-red-400">{error}</p>}
    </div>
  )
}