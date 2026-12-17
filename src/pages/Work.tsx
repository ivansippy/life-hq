import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { cx, surface } from '../lib/styles'
import ProjectCard, { type Project } from '../components/ProjectCard'
import { AddButton, Button, ErrorText, Field, Input, Muted, PageHeader, Select } from '../components/ui'

type Client = { id: string; name: string }

const NEW = '__new'

export default function Work() {
  const [projects, setProjects] = useState<Project[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [showForm, setShowForm] = useState(false)
  const [clientId, setClientId] = useState(NEW)
  const [newClient, setNewClient] = useState('')
  const [name, setName] = useState('')
  const [deadline, setDeadline] = useState('')
  const [quoted, setQuoted] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [p, c] = await Promise.all([
      supabase
        .from('projects')
        .select(`
          id, name, deadline, quoted_amount,
          clients ( name ),
          tasks ( id, title, est_minutes, due_date, scheduled_for, done, at_risk )
        `)
        .eq('status', 'active')
        .order('deadline', { nullsFirst: false })
        .order('created_at', { referencedTable: 'tasks' }),
      supabase.from('clients').select('id, name').order('name'),
    ])
    if (p.error || c.error) return setError((p.error ?? c.error)!.message)
    setProjects(p.data as unknown as Project[])
    setClients(c.data)
    if (c.data.length > 0) setClientId((prev) => (prev === NEW ? c.data[0].id : prev))
  }, [])

  useEffect(() => { load() }, [load])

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
    })
    if (error) return setError(error.message)

    setName(''); setDeadline(''); setQuoted(''); setNewClient('')
    setShowForm(false)
    load()
  }

  const totalMin = projects
    .flatMap((p) => p.tasks)
    .filter((t) => !t.done)
    .reduce((sum, t) => sum + (t.est_minutes ?? 0), 0)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Work"
        subtitle={`${projects.length} active project${projects.length === 1 ? '' : 's'}, ${+(totalMin / 60).toFixed(1)}h queued`}
      />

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

      {projects.map((p) => <ProjectCard key={p.id} project={p} onChange={load} />)}
      {projects.length === 0 && <Muted>No active projects.</Muted>}
    </div>
  )
}
