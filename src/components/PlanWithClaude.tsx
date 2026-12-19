import { useState } from 'react'
import { X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useToday } from '../lib/useToday'
import { dayMonth } from '../lib/dates'
import { Button, ErrorText, IconButton, Input, Textarea } from './ui'

type PlanTask = { title: string; est_minutes: number; due_date: string }
type Plan = { summary: string; tasks: PlanTask[]; risks: string[]; questions: string[] }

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
    if (error || !data) {
      // A function error hides its message in the response body; read it so we show the real reason
      const body = await error?.context?.json?.().catch(() => null)
      return setError(body?.error ?? error?.message ?? 'No plan returned')
    }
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
    <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/40 p-4">
      {!plan ? (
        <>
          <Textarea
            rows={5} value={description} onChange={(e) => setDescription(e.target.value)}
            placeholder="What's the project? Pages, features, what the client wants, anything you know."
            className="w-full"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onCancel}>Cancel</Button>
            <Button variant="primary" onClick={generate} disabled={loading}>
              {loading ? 'Claude is planning…' : 'Plan it'}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-zinc-300">{plan.summary}</p>
          <ul className="space-y-2">
            {tasks.map((t, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 text-sm">
                <Input
                  value={t.title} onChange={(e) => update(i, { title: e.target.value })}
                  className="min-w-40 flex-1" aria-label="Task title"
                />
                <Input
                  type="number" step="0.25" value={t.est_minutes / 60}
                  onChange={(e) => update(i, { est_minutes: Math.round(Number(e.target.value) * 60) })}
                  className="w-20" aria-label="Hours"
                />
                <span className="w-14 text-xs text-zinc-500">{dayMonth(t.due_date)}</span>
                <IconButton label="Remove task" danger onClick={() => setTasks((ts) => ts.filter((_, j) => j !== i))}>
                  <X className="size-4" />
                </IconButton>
              </li>
            ))}
          </ul>
          <p className="text-xs text-zinc-500 tabular-nums">{totalH}h total</p>
          {plan.questions.length > 0 && (
            <div className="space-y-1 text-sm">
              <p className="font-medium text-amber-300">Questions to settle</p>
              <ul className="list-disc space-y-0.5 pl-5 text-zinc-400">{plan.questions.map((q) => <li key={q}>{q}</li>)}</ul>
            </div>
          )}
          {plan.risks.length > 0 && (
            <div className="space-y-1 text-sm">
              <p className="font-medium text-red-300">Risks</p>
              <ul className="list-disc space-y-0.5 pl-5 text-zinc-400">{plan.risks.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={onCancel}>Cancel</Button>
            <Button variant="ghost" onClick={() => setPlan(null)}>Redo</Button>
            <Button variant="primary" onClick={save}>Add {tasks.length} tasks</Button>
          </div>
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  )
}
