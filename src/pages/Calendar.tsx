import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useToday } from '../lib/useToday'
import { addDays, dayMonth, shortDate } from '../lib/dates'
import { cx, label, surface } from '../lib/styles'
import { planOutreach } from '../lib/outreachPlan'
import type { Shot } from '../lib/content'
import { FOLLOW_UP_DAYS, type Lead } from '../components/LeadCard'
import PlanButton from '../components/PlanButton'
import { AddTaskForm, DayHoursForm, TaskEditForm } from '../components/CalendarForms'
import { Badge, Button, Checkbox, ErrorText, IconButton, Muted, PageHeader, Segmented } from '../components/ui'

type Area = 'racing' | 'work'

type Task = {
  id: string
  title: string
  area: Area
  done: boolean
  est_minutes: number | null
  at_risk: boolean
  pinned: boolean
  scheduled_for: string | null
  projects: { name: string; clients: { name: string } | null } | null
  deliverables: { type: string; sponsors: { name: string } | null } | null
}

type CalLead = Lead & { created_at: string }
type CalShot = Pick<Shot, 'id' | 'description' | 'scheduled_for' | 'status' | 'post_id'> & {
  posts: { title: string | null; hold_reason: string | null } | null
}
type DayHours = { date: string; minutes: number; note: string | null }
type Defaults = { weekday_minutes: number; weekend_minutes: number }
/** Which inline form is open, if any */
type OpenForm = { kind: 'hours' | 'add'; date: string } | null

/** One row on the calendar: a task, a first message to send, or a follow up */
type Item =
  | { kind: 'task'; key: string; date: string | null; area: Area; done: boolean; task: Task }
  | { kind: 'send' | 'follow'; key: string; date: string; area: Area; done: boolean; lead: CalLead }
  | { kind: 'shot'; key: string; date: string; area: Area; done: boolean; shot: CalShot }

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'racing', label: 'Racing' },
  { value: 'work', label: 'Work' },
] as const

const TRACK_LABEL: Record<Lead['track'], string> = { client: 'Client lead', job: 'Job lead', sponsor: 'Sponsor lead' }

/** Copy of an object without one key */
function omit<V>(o: Record<string, V>, key: string) {
  const copy = { ...o }
  delete copy[key]
  return copy
}

const hours = (min: number) => `${+(min / 60).toFixed(2)}h`

const isWeekend = (date: string) => {
  const d = new Date(date + 'T00:00').getDay()
  return d === 0 || d === 6
}

// Sponsor outreach belongs to racing, client and job outreach to work
const leadArea = (l: Lead): Area => (l.track === 'sponsor' ? 'racing' : 'work')

/** Monday of the week that contains `date` */
function mondayOf(date: string) {
  const day = new Date(date + 'T00:00').getDay()
  return addDays(date, -((day + 6) % 7))
}

const TASK_FIELDS =
  'id, title, area, done, est_minutes, at_risk, pinned, scheduled_for, projects ( name, clients ( name ) ), deliverables ( type, sponsors ( name ) )'

export default function Calendar() {
  const today = useToday()
  const [weekStart, setWeekStart] = useState(() => mondayOf(today))
  const [filter, setFilter] = useState<'all' | Area>('all')
  const [tasks, setTasks] = useState<Task[]>([])
  const [leads, setLeads] = useState<CalLead[]>([])
  const [shots, setShots] = useState<CalShot[]>([])
  const [dayHours, setDayHours] = useState<Map<string, DayHours>>(new Map())
  const [defaults, setDefaults] = useState<Defaults>({ weekday_minutes: 240, weekend_minutes: 120 })
  const [openForm, setOpenForm] = useState<OpenForm>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')

  // Leads checked off in this visit, kept so they stay visible (and can be unchecked) after saving.
  // The value is the lead as it was before, so undo can put it back exactly.
  const [sentNow, setSentNow] = useState<Record<string, CalLead>>({})
  const [followedNow, setFollowedNow] = useState<Record<string, { before: CalLead; date: string }>>({})

  const weekEnd = addDays(weekStart, 6)
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart])

  // Fetching and saving into state are split so the effect only sets state in a callback
  const fetchData = useCallback(async () => {
    const [scheduled, unscheduled, leadRes, hoursRes, settingsRes, shotRes] = await Promise.all([
      supabase.from('tasks').select(TASK_FIELDS).gte('scheduled_for', weekStart).lte('scheduled_for', weekEnd).order('created_at'),
      supabase.from('tasks').select(TASK_FIELDS).is('scheduled_for', null).eq('done', false).order('created_at'),
      supabase.from('leads').select('*').in('status', ['new', 'drafted', 'sent']),
      supabase.from('day_hours').select('date, minutes, note').gte('date', weekStart).lte('date', weekEnd),
      supabase.from('settings').select('weekday_minutes, weekend_minutes').single(),
      supabase.from('shots').select('id, description, scheduled_for, status, post_id, posts ( title, hold_reason )')
        .gte('scheduled_for', weekStart).lte('scheduled_for', weekEnd).neq('status', 'skipped').order('sort'),
    ])
    const err = scheduled.error ?? unscheduled.error ?? leadRes.error ?? hoursRes.error ?? settingsRes.error ?? shotRes.error
    if (err) return { error: err.message }
    return {
      tasks: [...(scheduled.data as unknown as Task[]), ...(unscheduled.data as unknown as Task[])],
      leads: leadRes.data as CalLead[],
      dayHours: new Map((hoursRes.data as DayHours[]).map((d) => [d.date, d])),
      defaults: settingsRes.data as Defaults,
      // Shots for a post on hold aren't being filmed right now
      shots: (shotRes.data as unknown as CalShot[]).filter((x) => !x.posts?.hold_reason),
    }
  }, [weekStart, weekEnd])

  const apply = useCallback((r: Awaited<ReturnType<typeof fetchData>>) => {
    if ('error' in r) return setError(r.error ?? 'Load failed')
    setError('')
    setTasks(r.tasks)
    setLeads(r.leads)
    setDayHours(r.dayHours)
    setDefaults(r.defaults)
    setShots(r.shots)
  }, [])
  const load = () => fetchData().then(apply)

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

  // Live refresh: Supabase Realtime tells us when tasks, leads or day hours change anywhere
  // (Today page, the morning planner, Claude via the connector). One replan can touch many
  // rows at once, so wait a moment and reload once instead of once per row.
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    const refresh = () => {
      clearTimeout(timer.current)
      timer.current = setTimeout(() => fetchData().then(apply), 400)
    }
    const channel = supabase
      .channel('calendar')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'day_hours' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shots' }, refresh)
      .subscribe()
    // Also reload when the app comes back to the front (phones pause connections in the background)
    const onVisible = () => document.visibilityState === 'visible' && refresh()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(timer.current)
      supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [fetchData, apply])

  const available = (date: string) =>
    dayHours.get(date)?.minutes ?? (isWeekend(date) ? defaults.weekend_minutes : defaults.weekday_minutes)

  async function replan() {
    setMsg('Replanning…')
    const { data, error } = await supabase.functions.invoke<{ placed: number; atRisk: number; unscheduled: number }>(
      'plan-schedule',
      { body: { today } },
    )
    if (error || !data) return setMsg(error?.message ?? 'Replanning failed')
    setMsg(`Replanned: ${data.placed} tasks placed` + (data.atRisk ? `, ${data.atRisk} at risk` : ''))
    load()
  }

  const closeForms = () => {
    setOpenForm(null)
    setEditing(null)
  }

  const items = useMemo(() => {
    const list: Item[] = tasks.map((t) => ({
      kind: 'task',
      key: `t-${t.id}`,
      date: t.scheduled_for,
      area: t.area,
      done: t.done,
      task: t,
    }))

    // First messages: still-open leads plus ones just sent, so checking one off doesn't shuffle the rest
    const toSend = [
      ...leads.filter((l) => (l.status === 'new' || l.status === 'drafted') && !sentNow[l.id]),
      ...Object.values(sentNow),
    ]
    const plan = planOutreach(toSend, today)
    for (const l of toSend) {
      list.push({ kind: 'send', key: `s-${l.id}`, date: plan.get(l.id)!, area: leadArea(l), done: !!sentNow[l.id], lead: l })
    }

    // Follow ups: overdue ones land on today
    for (const l of leads) {
      if (l.status !== 'sent' || !l.follow_up_on) continue
      const date = l.follow_up_on < today ? today : l.follow_up_on
      list.push({ kind: 'follow', key: `f-${l.id}-${date}`, date, area: leadArea(l), done: false, lead: l })
    }
    for (const { before, date } of Object.values(followedNow)) {
      list.push({ kind: 'follow', key: `fd-${before.id}`, date, area: leadArea(before), done: true, lead: before })
    }

    // Shots are filming reminders, not work: they never count toward the day's hours
    for (const sh of shots) {
      list.push({ kind: 'shot', key: `sh-${sh.id}`, date: sh.scheduled_for!, area: 'racing', done: sh.status === 'captured', shot: sh })
    }

    return list.filter((i) => filter === 'all' || i.area === filter)
  }, [tasks, leads, shots, sentNow, followedNow, today, filter])

  async function updateLead(id: string, patch: Partial<Lead>) {
    const { error } = await supabase
      .from('leads')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id)
    if (error) setError(error.message)
    return !error
  }

  async function toggle(item: Item) {
    if (item.kind === 'task') {
      const t = item.task
      // Show the change right away, then save; reload either way so we match the database
      setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))
      const { error } = await supabase.from('tasks').update({ done: !t.done }).eq('id', t.id)
      if (error) setError(error.message)
    } else if (item.kind === 'shot') {
      const sh = item.shot
      setShots((xs) => xs.map((x) => (x.id === sh.id ? { ...x, status: item.done ? 'todo' : 'captured' } : x)))
      const { error } = await supabase.from('shots').update({ status: item.done ? 'todo' : 'captured' }).eq('id', sh.id)
      if (error) setError(error.message)
    } else if (item.kind === 'send') {
      const l = item.lead
      if (item.done) {
        if (await updateLead(l.id, { status: l.status, follow_up_on: l.follow_up_on })) {
          setSentNow((s) => omit(s, l.id))
        }
      } else if (await updateLead(l.id, { status: 'sent', follow_up_on: addDays(today, FOLLOW_UP_DAYS) })) {
        setSentNow((s) => ({ ...s, [l.id]: l }))
      }
    } else {
      const l = item.lead
      if (item.done) {
        if (await updateLead(l.id, { follow_up_on: l.follow_up_on })) {
          setFollowedNow((f) => omit(f, l.id))
        }
      } else if (await updateLead(l.id, { follow_up_on: addDays(today, 7) })) {
        setFollowedNow((f) => ({ ...f, [l.id]: { before: l, date: item.date } }))
      }
    }
    load()
  }

  const unscheduled = items.filter((i) => i.date === null)
  const weekLabel = `${dayMonth(weekStart)} to ${dayMonth(weekEnd)}`

  return (
    <div className="space-y-5">
      <PageHeader title="Calendar" subtitle={weekLabel}>
        <div className="flex items-center gap-1">
          <IconButton label="Previous week" onClick={() => setWeekStart(addDays(weekStart, -7))}>
            <ChevronLeft className="size-4" />
          </IconButton>
          {weekStart !== mondayOf(today) && (
            <Button size="sm" variant="ghost" onClick={() => setWeekStart(mondayOf(today))}>
              This week
            </Button>
          )}
          <IconButton label="Next week" onClick={() => setWeekStart(addDays(weekStart, 7))}>
            <ChevronRight className="size-4" />
          </IconButton>
          <IconButton label="Refresh" onClick={load}>
            <RefreshCw className="size-4" />
          </IconButton>
        </div>
      </PageHeader>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented options={FILTERS} value={filter} onChange={setFilter} />
        <PlanButton today={today} onPlanned={load} />
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      {msg && <p className="text-sm text-zinc-400">{msg}</p>}

      <div className="space-y-4">
        {days.map((date) => {
          const list = items.filter((i) => i.date === date)
          const openMin = list.reduce((sum, i) => sum + (i.kind === 'task' && !i.done ? i.task.est_minutes ?? 0 : 0), 0)
          const isToday = date === today
          const past = date < today
          const def = isWeekend(date) ? defaults.weekend_minutes : defaults.weekday_minutes
          const row = dayHours.get(date)
          // A saved day that matches the default with no note counts as a normal day
          const own = row && (row.minutes !== def || row.note) ? row : undefined
          const cap = available(date)
          const form = openForm?.date === date ? openForm.kind : null
          return (
            <section key={date} className={cx('space-y-1.5', past && 'opacity-60')}>
              <div className="flex items-center gap-2 px-1">
                <h2 className={cx('text-sm font-medium', isToday ? 'text-zinc-50' : 'text-zinc-400')}>{shortDate(date)}</h2>
                {isToday && <Badge>Today</Badge>}
                {own?.note && <span className="truncate text-xs text-zinc-500">{own.note}</span>}
                <span className="ml-auto flex items-center gap-1">
                  {past ? (
                    openMin > 0 && <span className="text-xs text-zinc-500 tabular-nums">{hours(openMin)} left</span>
                  ) : (
                    <>
                      <button
                        onClick={() => setOpenForm(form === 'hours' ? null : { kind: 'hours', date })}
                        title="Change work hours for this day"
                        className={cx(
                          'rounded-md px-1.5 py-1 text-xs tabular-nums transition-colors hover:bg-white/5',
                          // Red when booked past the day's hours, amber when the day has its own hours
                          openMin > cap ? 'text-red-400' : own ? 'text-amber-300' : 'text-zinc-500 hover:text-zinc-200',
                        )}
                      >
                        {hours(openMin)} of {hours(cap)}
                      </button>
                      <IconButton label="Add a task on this day" onClick={() => setOpenForm(form === 'add' ? null : { kind: 'add', date })}>
                        <Plus className="size-4" />
                      </IconButton>
                    </>
                  )}
                </span>
              </div>
              {form === 'hours' && (
                <DayHoursForm
                  date={date}
                  current={own ?? null}
                  defaultMinutes={def}
                  onCancel={closeForms}
                  onSaved={() => {
                    closeForms()
                    replan()
                  }}
                />
              )}
              {form === 'add' && (
                <AddTaskForm
                  date={date}
                  onCancel={closeForms}
                  onSaved={() => {
                    closeForms()
                    load()
                  }}
                />
              )}
              {list.length === 0 ? (
                form !== 'add' && <p className="px-1 text-sm text-zinc-600">Nothing planned.</p>
              ) : (
                <ItemList items={list} onToggle={toggle} editing={editing} onEdit={setEditing} onSaved={() => { closeForms(); load() }} />
              )}
            </section>
          )
        })}
      </div>

      {unscheduled.length > 0 && (
        <section className="space-y-1.5 pt-2">
          <div className="px-1">
            <h2 className="text-sm font-medium text-zinc-400">Not scheduled yet</h2>
            <Muted>Didn't fit in the next two weeks, or has no estimate. Plan my week on Today places what fits.</Muted>
          </div>
          <ItemList items={unscheduled} onToggle={toggle} editing={editing} onEdit={setEditing} onSaved={() => { closeForms(); load() }} />
        </section>
      )}
    </div>
  )
}

function ItemList({
  items,
  onToggle,
  editing,
  onEdit,
  onSaved,
}: {
  items: Item[]
  onToggle: (i: Item) => void
  editing: string | null
  onEdit: (id: string | null) => void
  onSaved: () => void
}) {
  return (
    <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
      {items.map((i) => {
        const isEditing = i.kind === 'task' && editing === i.task.id
        return (
          <li key={i.key}>
            <div className="flex items-center gap-3 px-4 py-3">
              <Checkbox checked={i.done} onChange={() => onToggle(i)} label={title(i)} />
              {i.kind === 'task' ? (
                // Tap a task to edit it
                <button onClick={() => onEdit(isEditing ? null : i.task.id)} className="min-w-0 flex-1 text-left">
                  <Text item={i} />
                </button>
              ) : i.kind === 'shot' ? (
                <Link to="/sponsors?tab=content" className="min-w-0 flex-1">
                  <Text item={i} />
                </Link>
              ) : (
                <Link to={`/outreach?track=${i.lead.track}`} className="min-w-0 flex-1">
                  <Text item={i} />
                </Link>
              )}
              {i.kind === 'task' && i.task.at_risk && !i.done && <Badge tone="amber">At risk</Badge>}
              {i.kind === 'task' && i.task.est_minutes != null && (
                <span className="text-xs text-zinc-500 tabular-nums">{hours(i.task.est_minutes)}</span>
              )}
            </div>
            {isEditing && <TaskEditForm task={i.task} onCancel={() => onEdit(null)} onSaved={onSaved} />}
          </li>
        )
      })}
    </ul>
  )
}

function Text({ item }: { item: Item }) {
  return (
    <>
      <span className={cx('block truncate', item.done && 'text-zinc-500 line-through')}>{title(item)}</span>
      <span className="block truncate text-xs text-zinc-500">{meta(item)}</span>
    </>
  )
}

function title(i: Item) {
  if (i.kind === 'task') return i.task.title
  if (i.kind === 'shot') return `Film: ${i.shot.description}`
  return i.kind === 'send' ? `Send to ${i.lead.name}` : `Follow up with ${i.lead.name}`
}

function meta(i: Item) {
  if (i.kind === 'shot') return i.shot.post_id ? `Shot for ${i.shot.posts?.title ?? 'a post'}` : 'Everyday clip'
  if (i.kind !== 'task') return TRACK_LABEL[i.lead.track]
  const { projects: p, deliverables: d, area } = i.task
  if (d) return `${d.sponsors?.name ?? 'Sponsor'}, ${label(d.type).toLowerCase()}`
  if (p) return p.clients ? `${p.clients.name}, ${p.name}` : p.name
  return area === 'racing' ? 'Racing' : 'Work'
}
