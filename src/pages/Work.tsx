import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { supabase } from '../lib/supabase'
import { cx, surface } from '../lib/styles'
import ProjectCard, { type Project } from '../components/ProjectCard'
import ClientsList from '../components/ClientsList'
import Pipeline, { ServiceSelect } from '../components/Pipeline'
import CrmStats from '../components/CrmStats'
import Invoices from '../components/Invoices'
import { loadServices, type Service } from '../lib/crm'
import { AddButton, Button, ErrorText, Field, Input, Muted, PageHeader, Segmented, Select } from '../components/ui'

// Work holds everything for the business
const TABS = [
  { value: 'projects', label: 'Projects' },
  { value: 'clients', label: 'Clients' },
  { value: 'pipeline', label: 'Pipeline' },
  { value: 'invoices', label: 'Invoices' },
] as const
type Tab = (typeof TABS)[number]['value']

export default function Work() {
  // The tab lives in the address (?tab=clients) so links and the back button land on it
  const [params, setParams] = useSearchParams()
  const tab: Tab = TABS.find((t) => t.value === params.get('tab'))?.value ?? 'projects'
  // Bumped whenever deals, retainers or projects change, so the stats reload
  const [version, setVersion] = useState(0)
  const bump = useCallback(() => setVersion((v) => v + 1), [])

  return (
    <div className="space-y-4">
      <PageHeader title="Work" />
      <CrmStats version={version} />
      <Segmented options={TABS} value={tab} onChange={(t) => setParams(t === 'projects' ? {} : { tab: t }, { replace: true })} />
      {tab === 'clients' ? (
        <ClientsList />
      ) : tab === 'pipeline' ? (
        <Pipeline onChange={bump} />
      ) : tab === 'invoices' ? (
        <Invoices onChange={bump} />
      ) : (
        <Projects onChange={bump} />
      )}
    </div>
  )
}

type Client = { id: string; name: string }

const NEW = '__new'

function Projects({ onChange }: { onChange: () => void }) {
  const [projects, setProjects] = useState<Project[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [services, setServices] = useState<Service[]>([])
  const [serviceId, setServiceId] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [clientId, setClientId] = useState(NEW)
  const [newClient, setNewClient] = useState('')
  const [name, setName] = useState('')
  const [deadline, setDeadline] = useState('')
  const [quoted, setQuoted] = useState('')
  const [error, setError] = useState('')

  // Fetch and apply are split so the effect only sets state in a callback
  const fetchData = useCallback(async () => {
    const [p, c, s] = await Promise.all([
      supabase
        .from('projects')
        .select(`
          id, name, deadline, quoted_amount, client_id, service_id,
          clients ( name ),
          tasks ( id, title, est_minutes, due_date, scheduled_for, done, at_risk )
        `)
        .eq('status', 'active')
        .order('deadline', { nullsFirst: false })
        .order('created_at', { referencedTable: 'tasks' }),
      supabase.from('clients').select('id, name').order('name'),
      loadServices().catch(() => [] as Service[]),
    ])
    if (p.error || c.error) return { error: (p.error ?? c.error)!.message }
    return { projects: p.data as unknown as Project[], clients: c.data as Client[], services: s }
  }, [])

  const apply = useCallback((r: Awaited<ReturnType<typeof fetchData>>) => {
    if ('error' in r) return setError(r.error ?? 'Load failed')
    setProjects(r.projects)
    setClients(r.clients)
    setServices(r.services)
    if (r.clients.length > 0) setClientId((prev) => (prev === NEW ? r.clients[0].id : prev))
  }, [])

  const load = () => {
    fetchData().then(apply)
    onChange()
  }

  // The retainer to offer when a project for this service is done
  const offerFor = (p: Project) => {
    const s = services.find((x) => x.id === p.service_id)
    return s?.follow_on_service_id ? services.find((x) => x.id === s.follow_on_service_id) : undefined
  }

  function pickService(id: string) {
    setServiceId(id)
    const s = services.find((x) => x.id === id)
    if (s && !quoted) setQuoted(String(s.price))
    if (s && !name) setName(s.name)
  }

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

  async function addProject(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!name.trim()) return setError('Project needs a name')

    let cid = clientId
    if (clientId === NEW) {
      if (!newClient.trim()) return setError('Enter a client name')
      const { data, error } = await supabase
        .from('clients')
        .insert({ name: newClient })
        .select('id')
        .single()
      if (error) return setError(error.message)
      cid = data.id
    }

    const { error } = await supabase.from('projects').insert({
      client_id: cid,
      name,
      deadline: deadline || null,
      quoted_amount: quoted ? Number(quoted) : null,
      service_id: serviceId || null,
    })
    if (error) return setError(error.message)

    setName(''); setDeadline(''); setQuoted(''); setNewClient(''); setServiceId('')
    setShowForm(false)
    load()
  }

  const totalMin = projects
    .flatMap((p) => p.tasks)
    .filter((t) => !t.done)
    .reduce((sum, t) => sum + (t.est_minutes ?? 0), 0)

  return (
    <div className="space-y-4">
      <p className="px-1 text-sm text-zinc-500">
        {projects.length} active project{projects.length === 1 ? '' : 's'}, {+(totalMin / 60).toFixed(1)}h queued
      </p>

      {showForm ? (
        <form onSubmit={addProject} className={cx(surface, 'space-y-4 p-4 sm:p-5')}>
          <h2 className="font-medium">New project</h2>
          <Field label="Client">
            <Select value={clientId} onChange={(e) => setClientId(e.target.value)} className="w-full">
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value={NEW}>New client…</option>
            </Select>
          </Field>
          {clientId === NEW && (
            <Field label="Client name">
              <Input value={newClient} onChange={(e) => setNewClient(e.target.value)} className="w-full" />
            </Field>
          )}
          <Field label="Service">
            <ServiceSelect services={services} value={serviceId} onChange={pickService} kinds={['one_time', 'hourly']} />
          </Field>
          <Field label="Project name">
            <Input value={name} onChange={(e) => setName(e.target.value)} className="w-full" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Deadline">
              <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="w-full" />
            </Field>
            <Field label="Quoted ($)">
              <Input type="number" inputMode="decimal" value={quoted} onChange={(e) => setQuoted(e.target.value)} className="w-full" />
            </Field>
          </div>
          {error && <ErrorText>{error}</ErrorText>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>Cancel</Button>
            <Button variant="primary">Save project</Button>
          </div>
        </form>
      ) : (
        <AddButton onClick={() => setShowForm(true)}>Add project</AddButton>
      )}

      {projects.map((p) => <ProjectCard key={p.id} project={p} offer={offerFor(p)} onChange={load} />)}
      {projects.length === 0 && <Muted>No active projects.</Muted>}
    </div>
  )
}
