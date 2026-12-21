import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/format'
import { shortDate, daysBetween } from '../lib/dates'
import { useToday } from '../lib/useToday'
import { cx, surface } from '../lib/styles'
import { priceLabel, type Service } from '../lib/crm'
import PlanWithClaude from './PlanWithClaude'
import { Badge, Button, Checkbox, ErrorText, Field, IconButton, Input } from './ui'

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
  client_id: string | null
  service_id: string | null
  clients: { name: string } | null
  tasks: ProjectTask[]
}

const hrs = (min: number) => `${+(min / 60).toFixed(2)}h`

export default function ProjectCard({
  project,
  offer,
  onChange,
}: {
  project: Project
  /** The retainer to offer once this project is done (from its service) */
  offer?: Service
  onChange: () => void
}) {
  const today = useToday()
  const [title, setTitle] = useState('')
  const [est, setEst] = useState('1')
  const [due, setDue] = useState('')
  const [error, setError] = useState('')
  const [planning, setPlanning] = useState(false)
  const [offering, setOffering] = useState(false)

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
    const { error } = await supabase.from('projects').update({ status: 'done' }).eq('id', project.id)
    if (error) return setError(error.message)
    // A finished build is the moment to offer the matching retainer
    if (offer && project.client_id) return setOffering(true)
    onChange()
  }

  if (offering && offer) {
    return <RetainerOffer project={project} offer={offer} onDone={onChange} />
  }

  const open = project.tasks.filter((t) => !t.done)
  const remaining = open.reduce((sum, t) => sum + (t.est_minutes ?? 0), 0)
  const daysLeft = project.deadline ? daysBetween(today, project.deadline) : null

  return (
    <section className={cx(surface, 'space-y-4 p-4 sm:p-5')}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="font-semibold text-zinc-50">{project.name}</h2>
          <p className="text-sm text-zinc-400">
            {project.clients?.name ?? 'No client'}
            {project.quoted_amount != null && (
              <span className="text-zinc-500 tabular-nums">, {money(Number(project.quoted_amount))}</span>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-zinc-500">
            <span className="tabular-nums">{hrs(remaining)} left</span>
            {daysLeft !== null &&
              (daysLeft < 0 ? (
                <Badge tone="red">{-daysLeft}d past deadline</Badge>
              ) : daysLeft <= 3 ? (
                <Badge tone="amber">Due in {daysLeft}d</Badge>
              ) : (
                <span>Due in {daysLeft}d</span>
              ))}
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={complete} className="-mr-2">
          <Check className="size-4" />
          Complete
        </Button>
      </div>

      {planning ? (
        <PlanWithClaude
          project={project}
          onDone={() => { setPlanning(false); onChange() }}
          onCancel={() => setPlanning(false)}
        />
      ) : (
        <Button size="sm" onClick={() => setPlanning(true)}>
          Plan with Claude
        </Button>
      )}

      {project.tasks.length === 0 ? (
        <p className="text-sm text-zinc-500">Break this project into tasks.</p>
      ) : (
        <ul className="-mx-1 divide-y divide-white/[0.04]">
          {project.tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-1 py-2 text-sm">
              <Checkbox checked={t.done} onChange={() => toggle(t)} label={t.title} />
              <span className={cx('min-w-0 flex-1 truncate', t.done && 'text-zinc-500 line-through')}>{t.title}</span>
              {t.at_risk && !t.done && <Badge tone="amber">At risk</Badge>}
              {t.scheduled_for && !t.done && (
                <span className="hidden text-xs text-zinc-500 sm:inline">{shortDate(t.scheduled_for)}</span>
              )}
              {t.est_minutes != null && <span className="text-xs text-zinc-500 tabular-nums">{hrs(t.est_minutes)}</span>}
              <IconButton label="Delete task" danger onClick={() => removeTask(t)} className="-my-1">
                <X className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={addTask} className="flex flex-wrap gap-2">
        <Input placeholder="New task" value={title} onChange={(e) => setTitle(e.target.value)} className="min-w-40 flex-1" />
        <label className="flex items-center gap-1.5 text-sm text-zinc-500">
          <Input
            type="number" inputMode="decimal" step="0.25" min="0.25" value={est}
            onChange={(e) => setEst(e.target.value)} className="w-20" aria-label="Estimate in hours"
          />
          h
        </label>
        <Input
          type="date" value={due} onChange={(e) => setDue(e.target.value)}
          title="Due (defaults to project deadline)" aria-label="Due date"
        />
        <Button>Add</Button>
      </form>
      {error && <ErrorText>{error}</ErrorText>}
    </section>
  )
}

/** Shown after Complete when the project's service has a follow on retainer */
function RetainerOffer({ project, offer, onDone }: { project: Project; offer: Service; onDone: () => void }) {
  const today = useToday()
  const [starting, setStarting] = useState(false)
  const [start, setStart] = useState('')
  const [amount, setAmount] = useState(String(offer.price))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const client = project.clients?.name ?? 'this client'

  // Track the offer as a deal at proposal stage, so it shows in the pipeline
  async function createDeal() {
    setBusy(true)
    const { error } = await supabase.from('deals').insert({
      client_id: project.client_id,
      service_id: offer.id,
      value: offer.price,
      stage: 'proposal',
      notes: `Follow on from ${project.name}`,
    })
    setBusy(false)
    if (error) return setError(error.message)
    onDone()
  }

  // They already said yes
  async function startRetainer() {
    const n = Number(amount)
    if (!(n > 0)) return setError('Monthly amount must be above 0')
    setBusy(true)
    const date = start || today
    const { error } = await supabase.from('retainers').insert({
      client_id: project.client_id,
      service_id: offer.id,
      monthly_amount: n,
      start_date: date,
      next_bill_date: date,
    })
    setBusy(false)
    if (error) return setError(error.message)
    onDone()
  }

  return (
    <section className={cx(surface, 'space-y-3 p-4 sm:p-5')}>
      <div>
        <h2 className="font-semibold text-zinc-50">{project.name} is done</h2>
        <p className="text-sm text-zinc-400">
          Offer {client} the {offer.name} ({priceLabel(offer)})?
        </p>
      </div>
      {starting ? (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Monthly ($)">
            <Input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-28" />
          </Field>
          <Field label="Start date">
            <Input type="date" value={start || today} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Button size="sm" variant="primary" disabled={busy} onClick={startRetainer}>Start retainer</Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" disabled={busy} onClick={createDeal}>Create deal</Button>
          <Button size="sm" disabled={busy} onClick={() => setStarting(true)}>They said yes, start retainer</Button>
        </div>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      <Button size="sm" variant="ghost" onClick={onDone}>Not now</Button>
    </section>
  )
}
