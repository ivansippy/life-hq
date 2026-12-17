import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import ProjectCard, { type Project } from '../components/ProjectCard'

type Client = { id: string; name: string }

const input = 'rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2'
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
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">Work</h1>
        <span className="text-sm text-zinc-400">{+(totalMin / 60).toFixed(1)}h queued</span>
      </div>

      {showForm ? (
        <form onSubmit={addProject} className="rounded-xl border border-zinc-900 p-4 space-y-3">
          <select value={clientId} onChange={(e) => setClientId(e.target.value)} className={`${input} w-full`}>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value={NEW}>+ New client</option>
          </select>
          {clientId === NEW && (
            <input placeholder="Client name" value={newClient} onChange={(e) => setNewClient(e.target.value)} className={`${input} w-full`} />
          )}
          <input placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} className={`${input} w-full`} />
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm text-zinc-500">
              Deadline
              <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={`${input} w-full mt-1`} />
            </label>
            <label className="text-sm text-zinc-500">
              Quoted ($)
              <input type="number" inputMode="decimal" value={quoted} onChange={(e) => setQuoted(e.target.value)} className={`${input} w-full mt-1`} />
            </label>
          </div>
          {error && <p className="text-red-400 text-sm">{error}</p>}
          <div className="flex gap-2">
            <button className="flex-1 rounded-lg bg-emerald-500 text-zinc-950 font-medium py-2">Save project</button>
            <button type="button" onClick={() => setShowForm(false)} className="rounded-lg px-4 text-zinc-400">Cancel</button>
          </div>
        </form>
      ) : (
        <button onClick={() => setShowForm(true)} className="w-full rounded-xl border border-dashed border-zinc-800 py-3 text-zinc-400">
          + Add project
        </button>
      )}

      {projects.map((p) => <ProjectCard key={p.id} project={p} onChange={load} />)}
      {projects.length === 0 && <p className="text-zinc-500 text-sm">No active projects.</p>}
    </div>
  )
}