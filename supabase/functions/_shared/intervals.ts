
/** The intervals.icu event fields we read (calendar workouts and races) */
export type IcuEvent = {
  category: string
  name?: string
  description?: string | null
  icu_training_load?: number | null
  moving_time?: number | null
}

/** The intervals.icu wellness fields we read */
export type IcuWellness = {
  ctl?: number | null
  atl?: number | null
  sportInfo?: { type: string; eftp?: number | null }[]
}

export type TrainingDay = { load: number; race: boolean; workouts: string[] }

/** Planned training per day from intervals.icu. Returns an empty map on any failure. */
export async function trainingByDay(oldest: string, newest: string) {
  const out = new Map<string, TrainingDay>()
  const key = Deno.env.get('INTERVALS_API_KEY')
  const athlete = Deno.env.get('INTERVALS_ATHLETE_ID')
  if (!key || !athlete) return out

  try {
    const res = await fetch(
      `https://intervals.icu/api/v1/athlete/${athlete}/events?oldest=${oldest}&newest=${newest}`,
      { headers: { Authorization: 'Basic ' + btoa('API_KEY:' + key) } },
    )
    if (!res.ok) return out
    for (const e of await res.json()) {
      const date = String(e.start_date_local).slice(0, 10)
      const day = out.get(date) ?? { load: 0, race: false, workouts: [] }
      if (e.category === 'WORKOUT') day.load += e.icu_training_load ?? 0
      if (String(e.category).startsWith('RACE')) day.race = true
      if (e.category === 'WORKOUT' || String(e.category).startsWith('RACE')) day.workouts.push(String(e.name ?? e.category))
      out.set(date, day)
    }
  } catch {
    // Training data is a bonus. Never let it break scheduling.
  }
  return out
}/** One day's training picture: planned workouts plus fitness/fatigue/form. Null if unavailable. */
export async function trainingSnapshot(date: string) {
  const key = Deno.env.get('INTERVALS_API_KEY')
  const athlete = Deno.env.get('INTERVALS_ATHLETE_ID')
  if (!key || !athlete) return null

  const headers = { Authorization: 'Basic ' + btoa('API_KEY:' + key) }
  const base = `https://intervals.icu/api/v1/athlete/${athlete}`

  try {
    const [ev, wl] = await Promise.all([
      fetch(`${base}/events?oldest=${date}&newest=${date}`, { headers }),
      fetch(`${base}/wellness/${date}`, { headers }),
    ])
    const events: IcuEvent[] = ev.ok ? await ev.json() : []
    const w: IcuWellness | null = wl.ok ? await wl.json() : null
    return {
      workouts: events
        .filter((e) => e.category === 'WORKOUT')
        .map((e) => ({
          name: e.name,
          description: e.description ?? '',
          load: e.icu_training_load ?? null,
          minutes: e.moving_time ? Math.round(e.moving_time / 60) : null,
        })),
      race: events.some((e) => String(e.category).startsWith('RACE')),
      fitness: w?.ctl != null ? Math.round(w.ctl) : null,
      fatigue: w?.atl != null ? Math.round(w.atl) : null,
      form: w?.ctl != null && w?.atl != null ? Math.round(w.ctl - w.atl) : null,
    }
  } catch {
    return null
  }
}