import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'
import type { IcuEvent, IcuWellness } from '../_shared/intervals.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })

Deno.serve(async (req) => {
  // Browsers send a "preflight" OPTIONS request before the real one
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  // 1. Make sure the caller is logged in as you
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } },
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Not signed in' }, 401)

  // 2. Validate input: never trust what the browser sends
  const { date } = await req.json()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: 'Bad date' }, 400)

  // 3. Call intervals.icu with the secret key
  const athlete = Deno.env.get('INTERVALS_ATHLETE_ID')
  const auth = 'Basic ' + btoa('API_KEY:' + Deno.env.get('INTERVALS_API_KEY'))
  const base = `https://intervals.icu/api/v1/athlete/${athlete}`

  const [eventsRes, wellnessRes] = await Promise.all([
    fetch(`${base}/events?oldest=${date}&newest=${date}`, { headers: { Authorization: auth } }),
    fetch(`${base}/wellness/${date}`, { headers: { Authorization: auth } }),
  ])
  if (!eventsRes.ok) return json({ error: `intervals.icu returned ${eventsRes.status}` }, 502)

  const events: IcuEvent[] = await eventsRes.json()
  const wellness: IcuWellness | null = wellnessRes.ok ? await wellnessRes.json() : null

  // 4. Send back only what the app needs
  const workouts = events
    .filter((e) => e.category === 'WORKOUT')
    .map((e) => ({
      name: e.name,
      description: e.description ?? '',
      load: e.icu_training_load ?? null,
      seconds: e.moving_time ?? null,
    }))

  const fitness = wellness?.ctl ?? null
  const fatigue = wellness?.atl ?? null
  const ride = wellness?.sportInfo?.find((s) => s.type === 'Ride')

  return json({
    workouts,
    fitness: fitness != null ? Math.round(fitness) : null,
    fatigue: fatigue != null ? Math.round(fatigue) : null,
    form: fitness != null && fatigue != null ? Math.round(fitness - fatigue) : null,
    eftp: ride?.eftp != null ? Math.round(ride.eftp) : null,
  })
})