import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { localDate } from '../lib/format'
import { cx, surface } from '../lib/styles'
import TripCard, { type Trip } from '../components/TripCard'
import { AddButton, Button, ErrorText, Field, Input, Muted, PageHeader, SectionTitle } from '../components/ui'

export default function Trips() {
  const [trips, setTrips] = useState<Trip[]>([])
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [destination, setDestination] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [budget, setBudget] = useState('')
  const [error, setError] = useState('')

  // Fetch only returns data; apply puts it in state
  const fetchData = useCallback(() => supabase
      .from('trips')
      .select(`
        id, name, destination, start_date, end_date, budget, notes,
        expenses ( id, memo, category, amount, spent_on )
      `)
      .order('start_date')
      .order('spent_on', { referencedTable: 'expenses' }), [])
  const apply = useCallback(({ data, error }: Awaited<ReturnType<typeof fetchData>>) => {
    if (error) setError(error.message)
    else setTrips(data)
  }, [])
  const load = () => fetchData().then(apply)

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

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
    <div className="space-y-4">
      <PageHeader
        title="Trips"
        subtitle={`${upcoming.length} upcoming`}
      />

      {showForm ? (
        <form onSubmit={addTrip} className={cx(surface, 'space-y-4 p-4 sm:p-5')}>
          <h2 className="font-medium">New trip</h2>
          <Field label="Name">
            <Input placeholder="Fruita Fat Tire" value={name} onChange={(e) => setName(e.target.value)} className="w-full" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Destination">
              <Input value={destination} onChange={(e) => setDestination(e.target.value)} className="w-full" />
            </Field>
            <Field label="Budget ($)">
              <Input type="number" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} className="w-full" />
            </Field>
            <Field label="Start">
              <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="w-full" />
            </Field>
            <Field label="End">
              <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className="w-full" />
            </Field>
          </div>
          {error && <ErrorText>{error}</ErrorText>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>Cancel</Button>
            <Button variant="primary">Save trip</Button>
          </div>
        </form>
      ) : (
        <AddButton onClick={() => setShowForm(true)}>Add trip</AddButton>
      )}

      {upcoming.map((t) => <TripCard key={t.id} trip={t} onChange={load} />)}
      {upcoming.length === 0 && <Muted>No upcoming trips.</Muted>}

      {past.length > 0 && (
        <div className="space-y-4 pt-4">
          <SectionTitle>Past</SectionTitle>
          {past.map((t) => <TripCard key={t.id} trip={t} onChange={load} />)}
        </div>
      )}
    </div>
  )
}
