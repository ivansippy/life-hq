export type TrainingDay = { load: number; race: boolean }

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
      const day = out.get(date) ?? { load: 0, race: false }
      if (e.category === 'WORKOUT') day.load += e.icu_training_load ?? 0
      if (String(e.category).startsWith('RACE')) day.race = true
      out.set(date, day)
    }
  } catch {
    // Training data is a bonus. Never let it break scheduling.
  }
  return out
}