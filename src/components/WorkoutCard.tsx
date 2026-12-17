import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Workout = {
  name: string
  description: string
  load: number | null
  seconds: number | null
}
type Data = {
  workouts: Workout[]
  fitness: number | null
  fatigue: number | null
  form: number | null
  eftp: number | null
}

function formLabel(form: number) {
  if (form > 5) return 'Fresh'
  if (form >= -10) return 'Neutral'
  if (form >= -30) return 'Productive load'
  return 'Deep fatigue'
}

export default function WorkoutCard({ date }: { date: string }) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.functions
      .invoke<Data>('todays-workout', { body: { date } })
      .then(({ data, error }) =>
        error ? setError(error.message) : setData(data),
      )
  }, [date])

  if (error) return <p className="text-red-400 text-sm">Workout: {error}</p>
  if (!data)
    return (
      <div className="rounded-xl bg-zinc-900 p-4 text-zinc-500">
        Loading workout…
      </div>
    )

  return (
    <section className="rounded-xl bg-zinc-900 p-4 space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm uppercase tracking-wide text-zinc-500">
          Workout
        </h2>
        {data.form != null && (
          <span className="text-sm text-zinc-400">
            Form {data.form > 0 ? '+' : ''}
            {data.form} · {formLabel(data.form)}
          </span>
        )}
      </div>

      {data.workouts.length === 0 ? (
        <p className="text-zinc-400">Nothing planned today.</p>
      ) : (
        data.workouts.map((w, i) => (
          <div key={i}>
            <p className="font-medium">{w.name}</p>
            <p className="text-sm text-zinc-400">
              {w.seconds ? `${Math.round(w.seconds / 60)} min` : ''}
              {w.load ? ` · load ${w.load}` : ''}
            </p>
            {w.description && (
              <p className="text-sm text-zinc-400 whitespace-pre-line mt-1">
                {w.description}
              </p>
            )}
          </div>
        ))
      )}

      <p className="text-xs text-zinc-500">
        {[
          data.fitness != null && `Fitness ${data.fitness}`,
          data.fatigue != null && `Fatigue ${data.fatigue}`,
          data.eftp != null && `eFTP ${data.eftp} W`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </section>
  )
}
