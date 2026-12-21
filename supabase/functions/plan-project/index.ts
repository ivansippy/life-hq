import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { cors, json } from '../_shared/http.ts'
import { learningsFor } from '../_shared/learnings.ts'
import { claudeJSON } from '../_shared/claude.ts'

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          est_minutes: { type: 'integer' },
          due_date: { type: 'string', description: 'YYYY-MM-DD' },
        },
        required: ['title', 'est_minutes', 'due_date'],
        additionalProperties: false,
      },
    },
    risks: { type: 'array', items: { type: 'string' } },
    questions: { type: 'array', items: { type: 'string' } },
  },
  required: ['summary', 'tasks', 'risks', 'questions'],
  additionalProperties: false,
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  // Acts as the logged-in user, so RLS limits it to your rows
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } },
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Not signed in' }, 401)

  const { projectName, description, deadline, today } = await req.json()
  if (typeof description !== 'string' || description.length < 10 || description.length > 5000) {
    return json({ error: 'Describe the project in 10–5000 characters' }, 400)
  }

  // The app's "memory": your profile and your past work
  const [settingsRes, historyRes, learned] = await Promise.all([
    supabase.from('settings').select('about_me, weekday_minutes, weekend_minutes').single(),
    supabase
      .from('tasks')
      .select('title, est_minutes, projects ( name )')
      .eq('area', 'work')
      .eq('done', true)
      .not('project_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(40),
    learningsFor(supabase, user.id, ['planning']),
  ])
  const s = settingsRes.data
  // A task's project embeds as one object; supabase-js types it as a list without generated types
  type HistoryRow = { title: string; est_minutes: number | null; projects: { name: string } | null }
  const history = ((historyRes.data ?? []) as unknown as HistoryRow[])
    .map((t) => `- ${t.projects?.name ?? 'Project'}: ${t.title} (${t.est_minutes ?? '?'} min)`)
    .join('\n')

  const system = `You are the project planner inside Ivan's personal app. Break freelance projects into concrete, schedulable tasks.

About Ivan:
${s?.about_me || '(no profile yet)'} ${learned}

Capacity: ${(s?.weekday_minutes ?? 240) / 60}h on weekdays, ${(s?.weekend_minutes ?? 120) / 60}h on weekends. Training comes first.

Rules:
- Each task 15–240 minutes. Split anything bigger.
- Estimate realistically for a solo freelancer, including client review rounds, revisions, QA and launch.
- Due dates between today and the deadline, in logical order, leaving the final ~15% of the time as buffer.
- If there's no deadline, propose a realistic one and use it.
- Put real unknowns in "questions" and anything that could blow the timeline in "risks". Don't invent requirements.`

  const userMsg = `Today: ${today}
Project: ${projectName}
Deadline: ${deadline ?? 'none set'}

Description:
${description}

Recently completed tasks (for calibrating estimates):
${history || '(none yet)'}`

  // Any failure comes back as JSON with CORS headers, so the app shows the real error
  try {
    const plan = await claudeJSON({ system, user: userMsg, schema: PLAN_SCHEMA })
    return json(plan)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 502)
  }
})