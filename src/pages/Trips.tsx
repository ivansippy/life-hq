import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { localDate } from '../lib/format'
import TripCard, { type Trip } from '../components/TripCard'

const input = 'rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2'

export default function Trips() {
  const [trips, setTrips] = useState<Trip[]>([])
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [destination, setDestination] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [budget, setBudget] = useState('')
  const [error, setError] = useState('')

  async function load() {
    const { data, error } = await supabase
      .from('trips')
      .select(`
        id, name, destination, start_date, end_date, budget, notes,
        expenses ( id, memo, category, amount, spent_on )
      `)
      .order('start_date')
      .order('spent_on', { referencedTable: 'expenses' })
    if (error) setError(error.message)
    else setTrips(data)
  }

  useEffect(() => { load() }, [])

  async function addTrip(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!name.trim() || !start) return setError('Name and start date are required')
    const endDate = end || start
    if (endDate < start) return setError('End date is before the start date')
    const { error } = await supabase.from('trips').insert({
      name,
      destination: destination || null,
      start_date: start,
      end_date: endDate,
      budget: budget ? Number(budget) : null,
    })
    if (error) return setError(error.message)
    setName(''); setDestination(''); setStart(''); setEnd(''); setBudget('')
    setShowForm(false)
    load()
  }

  const today = localDate()
  const upcoming = trips.filter((t) => t.end_date >= today)
  const past = trips.filter((t) => t.end_date < today).reverse()

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Trips</h1>

      {showForm ? (
        <form onSubmit={addTrip} className="rounded-xl border border-zinc-900 p-4 space-y-3">
          <input placeholder="Trip name (e.g. Fruita Fat Tire)" value={name} onChange={(e) => setName(e.target.value)} className={`${input} w-full`} />
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="Destination" value={destination} onChange={(e) => setDestination(e.target.value)} className={input} />
            <input type="number" inputMode="decimal" placeholder="Budget ($)" value={budget} onChange={(e) => setBudget(e.target.value)} className={input} />
            <label className="text-sm text-zinc-500">
              Start
              <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={`${input} w-full mt-1`} />
            </label>
            <label className="text-sm text-zinc-500">
              End
              <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className={`${input} w-full mt-1`} />
            </label>
          </div>
          {error && <p className="text-red-400 text-sm">{error}</p>}
          <div className="flex gap-2">
            <button className="flex-1 rounded-lg bg-emerald-500 text-zinc-950 font-medium py-2">Save trip</button>
            <button type="button" onClick={() => setShowForm(false)} className="rounded-lg px-4 text-zinc-400">Cancel</button>
          </div>
        </form>
      ) : (
        <button onClick={() => setShowForm(true)} className="w-full rounded-xl border border-dashed border-zinc-800 py-3 text-zinc-400">
          + Add trip
        </button>
      )}

      {upcoming.map((t) => <TripCard key={t.id} trip={t} onChange={load} />)}
      {upcoming.length === 0 && <p className="text-zinc-500 text-sm">No upcoming trips.</p>}

      {past.length > 0 && (
        <>
          <h2 className="text-sm uppercase tracking-wide text-zinc-500 pt-4">Past</h2>
          {past.map((t) => <TripCard key={t.id} trip={t} onChange={load} />)}
        </>
      )}
    </div>
  )
}