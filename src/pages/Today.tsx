import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useToday } from '../lib/useToday'
import { longDate } from '../lib/dates'
import { cx, surface } from '../lib/styles'
import WorkoutCard from '../components/WorkoutCard'
import MoneyCard from '../components/MoneyCard'
import NextTripCard from '../components/NextTripCard'
import DeliverablesCard from '../components/DeliverablesCard'
import InvoicesCard from '../components/InvoicesCard'
import PlanButton from '../components/PlanButton'
import BriefCard from '../components/BriefCard'
import InboxCard from '../components/InboxCard'
import FilmTodayCard from '../components/FilmTodayCard'
import { Badge, Button, Checkbox, Input, PageHeader, SectionTitle, Select } from '../components/ui'

type Task = {
  id: string
  title: string
  area: 'racing' | 'work'
  done: boolean
  est_minutes: number | null
  at_risk: boolean
}

const hours = (min: number) => `${+(min / 60).toFixed(2)}h`

export default function Today() {
  const today = useToday()
  const [tasks, setTasks] = useState<Task[]>([])
  const [title, setTitle] = useState('')
  const [area, setArea] = useState<'racing' | 'work'>('work')

  // Fetch only returns data; apply puts it in state
  const fetchData = useCallback(
    () => supabase.from('tasks').select('id, title, area, done, est_minutes, at_risk').eq('scheduled_for', today).order('created_at'),
    [today],
  )
  const apply = useCallback(({ data, error }: Awaited<ReturnType<typeof fetchData>>) => {
    if (error) console.error(error)
    else setTasks(data)
  }, [])
  const load = () => fetchData().then(apply)

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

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

  const plannedMin = tasks.filter((t) => !t.done).reduce((sum, t) => sum + (t.est_minutes ?? 0), 0)

  return (
    <div className="space-y-4">
      <PageHeader title="Today" subtitle={longDate(today)} />

      <BriefCard today={today} />
      <FilmTodayCard today={today} />
      <InboxCard today={today} />
      <WorkoutCard date={today} />

      <div className="grid gap-4 sm:grid-cols-2">
        <MoneyCard today={today} />
        <NextTripCard today={today} />
      </div>

      <DeliverablesCard today={today} />
      <InvoicesCard today={today} />

      <section className="space-y-3 pt-4">
        <SectionTitle aside={plannedMin > 0 && <span className="text-sm text-zinc-500">{hours(plannedMin)} of work left</span>}>
          Tasks
        </SectionTitle>

        <form onSubmit={add} className="flex gap-2">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Add a to-do"
            className="min-w-0 flex-1"
          />
          <Select value={area} onChange={(e) => setArea(e.target.value as 'racing' | 'work')}>
            <option value="work">Work</option>
            <option value="racing">Racing</option>
          </Select>
          <Button variant="primary" disabled={!title.trim()}>
            Add
          </Button>
        </form>

        {(['racing', 'work'] as const).map((a) => {
          const list = tasks.filter((t) => t.area === a)
          return (
            <div key={a} className="space-y-1.5">
              <h3 className="px-1 text-xs font-medium text-zinc-500">{a === 'racing' ? 'Racing' : 'Work'}</h3>
              {list.length === 0 ? (
                <p className="px-1 text-sm text-zinc-600">Nothing scheduled.</p>
              ) : (
                <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
                  {list.map((t) => (
                    <li key={t.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                        <Checkbox checked={t.done} onChange={() => toggle(t)} />
                        <span className={cx('min-w-0 flex-1', t.done && 'text-zinc-500 line-through')}>{t.title}</span>
                        {t.at_risk && !t.done && <Badge tone="amber">At risk</Badge>}
                        {t.est_minutes != null && (
                          <span className="text-xs text-zinc-500 tabular-nums">{hours(t.est_minutes)}</span>
                        )}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}

        <PlanButton today={today} onPlanned={load} />
      </section>
    </div>
  )
}
