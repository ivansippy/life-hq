import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import Card from './Card'
import { ErrorText, Muted } from './ui'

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
      .then(({ data, error }) => (error ? setError(error.message) : setData(data)))
  }, [date])

  const form =
    data?.form != null ? (
      <span className="text-xs text-zinc-400">
        Form <span className="text-zinc-200 tabular-nums">{data.form > 0 ? '+' : ''}{data.form}</span>
        <span className="text-zinc-500">, {formLabel(data.form).toLowerCase()}</span>
      </span>
    ) : null

  const stats = data
    ? ([
        ['Fitness', data.fitness],
        ['Fatigue', data.fatigue],
        ['eFTP', data.eftp != null ? `${data.eftp} W` : null],
      ] as const).filter(([, v]) => v != null)
    : []

  return (
    <Card title="Workout" action={form}>
      {error ? (
        <ErrorText>{error}</ErrorText>
      ) : !data ? (
        <Muted>Loading…</Muted>
      ) : (
        <>
          {data.workouts.length === 0 ? (
            <p className="text-zinc-300">Nothing planned today.</p>
          ) : (
            data.workouts.map((w, i) => (
              <div key={i} className="space-y-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-medium text-zinc-50">{w.name}</p>
                  <p className="shrink-0 text-sm text-zinc-500 tabular-nums">
                    {[w.seconds ? `${Math.round(w.seconds / 60)} min` : '', w.load ? `load ${w.load}` : '']
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </div>
                {w.description && (
                  <p className="text-sm leading-relaxed whitespace-pre-line text-zinc-400">{w.description}</p>
                )}
              </div>
            ))
          )}

          {stats.length > 0 && (
            <dl className="grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-3">
              {stats.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-zinc-500">{k}</dt>
                  <dd className="text-sm font-medium text-zinc-200 tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
    </Card>
  )
}
