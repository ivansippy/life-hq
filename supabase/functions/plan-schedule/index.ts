import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { cors, json } from '../_shared/http.ts'
import { addDays, buildSchedule, isWeekend, type Day } from '../_shared/scheduler.ts'
import { trainingByDay } from '../_shared/intervals.ts'

const HORIZON_DAYS = 14

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } },
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Not signed in' }, 401)

  const { today } = await req.json()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return json({ error: 'Bad date' }, 400)
  const lastDay = addDays(today, HORIZON_DAYS - 1)

  const [settingsRes, tasksRes, training] = await Promise.all([
    supabase.from('settings').select('weekday_minutes, weekend_minutes').single(),
    supabase
      .from('tasks')
      .select('id, est_minutes, due_date, created_at, pinned, scheduled_for')
      .eq('done', false)
      .not('est_minutes', 'is', null),
    trainingByDay(today, lastDay),
  ])
  if (settingsRes.error) return json({ error: settingsRes.error.message }, 500)
  if (tasksRes.error) return json({ error: tasksRes.error.message }, 500)

  const s = settingsRes.data
  const tasks = tasksRes.data

  // Build each day's capacity
  const days: Day[] = []
  for (let i = 0; i < HORIZON_DAYS; i++) {
    const date = addDays(today, i)
    let cap = isWeekend(date) ? s.weekend_minutes : s.weekday_minutes
    const t = training.get(date)
    if (t?.race) cap = 0
    else if (t && t.load >= 150) cap *= 0.5
    else if (t && t.load >= 100) cap *= 0.75

    const pinnedMin = tasks
      .filter((x) => x.pinned && x.scheduled_for === date)
      .reduce((sum, x) => sum + x.est_minutes, 0)

    days.push({ date, capacity: Math.max(0, Math.round(cap) - pinnedMin) })
  }

  const placements = buildSchedule(tasks.filter((x) => !x.pinned), days)

  const results = await Promise.all(
    placements.map((p) =>
      supabase.from('tasks').update({ scheduled_for: p.scheduled_for, at_risk: p.at_risk }).eq('id', p.id),
    ),
  )
  const failed = results.find((r) => r.error)
  if (failed) return json({ error: failed.error!.message }, 500)

  return json({
    placed: placements.filter((p) => p.scheduled_for).length,
    atRisk: placements.filter((p) => p.at_risk).length,
    unscheduled: placements.filter((p) => !p.scheduled_for).length,
    days: days.map((d) => ({ ...d, training: training.get(d.date) ?? null })),
  })
})