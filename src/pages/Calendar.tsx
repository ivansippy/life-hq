import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useToday } from '../lib/useToday'
import { addDays, dayMonth, shortDate } from '../lib/dates'
import { cx, label, surface } from '../lib/styles'
import { planOutreach } from '../lib/outreachPlan'
import { FOLLOW_UP_DAYS, type Lead } from '../components/LeadCard'
import { Badge, Button, Checkbox, ErrorText, IconButton, Muted, PageHeader, Segmented } from '../components/ui'

type Area = 'racing' | 'work'

type Task = {
  id: string
  title: string
  area: Area
  done: boolean
  est_minutes: number | null
  at_risk: boolean
  scheduled_for: string | null
  projects: { name: string; clients: { name: string } | null } | null
  deliverables: { type: string; sponsors: { name: string } | null } | null
}

type CalLead = Lead & { created_at: string }

/** One row on the calendar: a task, a first message to send, or a follow up */
type Item =
  | { kind: 'task'; key: string; date: string | null; area: Area; done: boolean; task: Task }
  | { kind: 'send' | 'follow'; key: string; date: string; area: Area; done: boolean; lead: CalLead }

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

// Sponsor outreach belongs to racing, client and job outreach to work
const leadArea = (l: Lead): Area => (l.track === 'sponsor' ? 'racing' : 'work')

/** Monday of the week that contains `date` */
function mondayOf(date: string) {
  const day = new Date(date + 'T00:00').getDay()
  return addDays(date, -((day + 6) % 7))
}

const TASK_FIELDS =
  'id, title, area, done, est_minutes, at_risk, scheduled_for, projects ( name, clients ( name ) ), deliverables ( type, sponsors ( name ) )'

export default function Calendar() {
  const today = useToday()
  const [weekStart, setWeekStart] = useState(() => mondayOf(today))
  const [filter, setFilter] = useState<'all' | Area>('all')
  const [tasks, setTasks] = useState<Task[]>([])
  const [leads, setLeads] = useState<CalLead[]>([])
  const [error, setError] = useState('')

  // Leads checked off in this visit, kept so they stay visible (and can be unchecked) after saving.
  // The value is the lead as it was before, so undo can put it back exactly.
  const [sentNow, setSentNow] = useState<Record<string, CalLead>>({})
  const [followedNow, setFollowedNow] = useState<Record<string, { before: CalLead; date: string }>>({})

  const weekEnd = addDays(weekStart, 6)
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart])

  // Fetching and saving into state are split so the effect only sets state in a callback
  const fetchData = useCallback(async () => {
    const [scheduled, unscheduled, leadRes] = await Promise.all([
      supabase.from('tasks').select(TASK_FIELDS).gte('scheduled_for', weekStart).lte('scheduled_for', weekEnd).order('created_at'),
      supabase.from('tasks').select(TASK_FIELDS).is('scheduled_for', null).eq('done', false).order('created_at'),
      supabase.from('leads').select('*').in('status', ['new', 'drafted', 'sent']),
    ])
    const err = scheduled.error ?? unscheduled.error ?? leadRes.error
    if (err) return { error: err.message }
    return {
      tasks: [...(scheduled.data as unknown as Task[]), ...(unscheduled.data as unknown as Task[])],
      leads: leadRes.data as CalLead[],
    }
  }, [weekStart, weekEnd])

  const apply = useCallback((r: Awaited<ReturnType<typeof fetchData>>) => {
    if ('error' in r) return setError(r.error ?? 'Load failed')
    setError('')
    setTasks(r.tasks)
    setLeads(r.leads)
  }, [])
  const load = () => fetchData().then(apply)

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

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

    return list.filter((i) => filter === 'all' || i.area === filter)
  }, [tasks, leads, sentNow, followedNow, today, filter])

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
        </div>
      </PageHeader>

      <Segmented options={FILTERS} value={filter} onChange={setFilter} />
      {error && <ErrorText>{error}</ErrorText>}

      <div className="space-y-4">
        {days.map((date) => {
          const list = items.filter((i) => i.date === date)
          const openMin = list.reduce((sum, i) => sum + (i.kind === 'task' && !i.done ? i.task.est_minutes ?? 0 : 0), 0)
          const isToday = date === today
          return (
            <section key={date} className={cx('space-y-1.5', date < today && 'opacity-60')}>
              <div className="flex items-baseline gap-2 px-1">
                <h2 className={cx('text-sm font-medium', isToday ? 'text-zinc-50' : 'text-zinc-400')}>{shortDate(date)}</h2>
                {isToday && <Badge>Today</Badge>}
                {openMin > 0 && <span className="ml-auto text-xs text-zinc-500 tabular-nums">{hours(openMin)} left</span>}
              </div>
              {list.length === 0 ? (
                <p className="px-1 text-sm text-zinc-600">Nothing planned.</p>
              ) : (
                <ItemList items={list} onToggle={toggle} />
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
          <ItemList items={unscheduled} onToggle={toggle} />
        </section>
      )}
    </div>
  )
}

function ItemList({ items, onToggle }: { items: Item[]; onToggle: (i: Item) => void }) {
  return (
    <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
      {items.map((i) => (
        <li key={i.key}>
          <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
            <Checkbox checked={i.done} onChange={() => onToggle(i)} />
            <span className="min-w-0 flex-1">
              <span className={cx('block truncate', i.done && 'text-zinc-500 line-through')}>{title(i)}</span>
              <span className="block truncate text-xs text-zinc-500">{meta(i)}</span>
            </span>
            {i.kind !== 'task' && (
              <Link
                to={`/outreach?track=${i.lead.track}`}
                onClick={(e) => e.stopPropagation()}
                className="text-xs text-zinc-500 hover:text-zinc-200"
              >
                Open
              </Link>
            )}
            {i.kind === 'task' && i.task.at_risk && !i.done && <Badge tone="amber">At risk</Badge>}
            {i.kind === 'task' && i.task.est_minutes != null && (
              <span className="text-xs text-zinc-500 tabular-nums">{hours(i.task.est_minutes)}</span>
            )}
          </label>
        </li>
      ))}
    </ul>
  )
}

function title(i: Item) {
  if (i.kind === 'task') return i.task.title
  return i.kind === 'send' ? `Send to ${i.lead.name}` : `Follow up with ${i.lead.name}`
}

function meta(i: Item) {
  if (i.kind !== 'task') return TRACK_LABEL[i.lead.track]
  const { projects: p, deliverables: d, area } = i.task
  if (d) return `${d.sponsors?.name ?? 'Sponsor'}, ${label(d.type).toLowerCase()}`
  if (p) return p.clients ? `${p.clients.name}, ${p.name}` : p.name
  return area === 'racing' ? 'Racing' : 'Work'
}
