import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { cors, json } from '../_shared/http.ts'
import { getCaller } from '../_shared/auth.ts'
import { claudeJSON } from '../_shared/claude.ts'
import { trainingSnapshot } from '../_shared/intervals.ts'
import { addDays, isWeekend } from '../_shared/scheduler.ts'
import { learningsFor } from '../_shared/learnings.ts'

type Brief = {
  headline: string
  training: string
  priorities: { task: string; why: string }[]
  heads_up: string[]
  money: string
  content: string
  closer: string
}

const BRIEF_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    training: { type: 'string' },
    priorities: {
      type: 'array',
      items: {
        type: 'object',
        properties: { task: { type: 'string' }, why: { type: 'string' } },
        required: ['task', 'why'],
        additionalProperties: false,
      },
    },
    heads_up: { type: 'array', items: { type: 'string' } },
    money: { type: 'string' },
    content: { type: 'string' },
    closer: { type: 'string' },
  },
  required: ['headline', 'training', 'priorities', 'heads_up', 'money', 'content', 'closer'],
  additionalProperties: false,
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  const caller = await getCaller(req)
  if (caller instanceof Response) return caller
  const { supabase, userId, today } = caller

  // Month range, done in UTC so the server timezone can't shift it
  const [y, m] = today.split('-').map(Number)
  const monthStart = today.slice(0, 8) + '01'
  const nextMonth = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)
  const daysLeftInMonth = Math.round((Date.parse(nextMonth) - Date.parse(today)) / 86_400_000)

  const day = Number(today.slice(8, 10))

  const [settings, todays, atRisk, deliverables, income, trip, training, outreach, learned, shots, posting, riskyPosts, nextPlan] = await Promise.all([
    supabase.from('settings')
      .select('about_me, weekday_minutes, weekend_minutes, monthly_target')
      .eq('user_id', userId).single(),
    supabase.from('tasks')
      .select('title, area, est_minutes, at_risk, due_date, projects ( name )')
      .eq('user_id', userId).eq('scheduled_for', today).eq('done', false),
    supabase.from('tasks')
      .select('title, due_date, scheduled_for')
      .eq('user_id', userId).eq('at_risk', true).eq('done', false),
    supabase.from('deliverables')
      .select('type, due_date, status, sponsors ( name )')
      .eq('user_id', userId).neq('status', 'done')
      .not('due_date', 'is', null).lte('due_date', addDays(today, 7))
      .order('due_date'),
    supabase.from('income')
      .select('amount')
      .eq('user_id', userId).gte('received_on', monthStart).lt('received_on', nextMonth),
    supabase.from('trips')
      .select('name, destination, start_date, end_date, budget, expenses ( amount )')
      .eq('user_id', userId).gte('end_date', today)
      .order('start_date').limit(1).maybeSingle(),
    trainingSnapshot(today),
    supabase.from('leads')
      .select('track, status, follow_up_on')
      .eq('user_id', userId)
      .or(`status.eq.drafted,and(status.eq.sent,follow_up_on.lte.${today})`),
    learningsFor(supabase, userId, ['brief', 'training', 'money', 'content']),
    // Content: what to film today, what goes out today, posts at risk, and next month's plan near month end
    supabase.from('shots')
      .select('description, post_id, posts ( title, hold_reason )')
      .eq('user_id', userId).eq('scheduled_for', today).eq('status', 'todo'),
    supabase.from('posts')
      .select('title, kind, status, sponsors ( name )')
      .eq('user_id', userId).eq('post_on', today).in('status', ['planned', 'filmed', 'edited']).is('hold_reason', null),
    supabase.from('posts')
      .select('title, post_on')
      .eq('user_id', userId).eq('at_risk', true).in('status', ['planned', 'filmed', 'edited']),
    day >= 28
      ? supabase.from('content_plans').select('status').eq('user_id', userId).eq('month', nextMonth).maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const s = settings.data
  const earned = (income.data ?? []).reduce((sum, r) => sum + Number(r.amount), 0)
  const target = Number(s?.monthly_target ?? 4000)

  // Everything Claude gets to know about today, as structured data
  type ShotRow = { description: string; post_id: string | null; posts: { title: string | null; hold_reason: string | null } | null }
  const filming = ((shots.data ?? []) as unknown as ShotRow[]).filter((x) => !x.posts?.hold_reason)
  const content = {
    shots_today: filming.filter((x) => x.post_id).map((x) => ({ post: x.posts?.title, shot: x.description })),
    everyday_clips_today: filming.filter((x) => !x.post_id).length,
    posting_today: posting.data ?? [],
    at_risk_posts: riskyPosts.data ?? [],
    // From the 28th: is next month's plan still waiting for approval?
    next_month_plan: day >= 28 ? (nextPlan.data?.status ?? 'none') : undefined,
  }

  const context = {
    today,
    weekday: new Date(today + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
    work_capacity_minutes: isWeekend(today) ? s?.weekend_minutes : s?.weekday_minutes,
    training,
    todays_tasks: todays.data ?? [],
    at_risk_tasks: atRisk.data ?? [],
    outreach_queue: outreach.data ?? [],
    deliverables_next_7_days: deliverables.data ?? [],
    content,
    money: { earned_this_month: earned, monthly_target: target, days_left_in_month: daysLeftInMonth },
    next_trip: trip.data
      ? {
          ...trip.data,
          spent: (trip.data.expenses ?? []).reduce((sum: number, x: { amount: number | string }) => sum + Number(x.amount), 0),
          expenses: undefined,
        }
      : null,
  }

  const system = `You write Ivan's morning brief inside his personal app, Life HQ. He reads it on his phone first thing.

About Ivan:
${s?.about_me || '(no profile yet)'} ${learned}

Rules:
- Training is priority #1. Open "training" with today's session and what his form number means for how hard to push work today. If there's no planned workout, say so in one line.
- "priorities": at most 3, picked only from todays_tasks, deliverables and at_risk_tasks. Never invent tasks. "why" is one short line.
- "heads_up": overdue or at-risk items, deliverables due within 2 days, trip prep. Empty array if nothing.
- "money": one line on progress toward the monthly target and the pace needed.
- "headline": one punchy line that sums up the day. "closer": one short, genuine line, no hype.
- Voice: direct, casual, concise, like a sharp friend who knows his calendar. No hyphens in prose. No emojis.
- On a hard training day, steer him toward lighter work. If the day looks empty, say so plainly.
- "content": one or two lines from content only: how many shots to film today and for which posts, plus any post going out today (remind him to post it himself and copy the caption from the Film today card). Mention everyday clips only as a count. Filming fits around training, never the other way round. Empty string if there is nothing to film or post.
- Posts in content.at_risk_posts go in heads_up as one line. If content.next_month_plan is "draft", add one heads_up line to review and approve next month's content plan; if it is "none", say no plan was drafted yet.
- If outreach_queue has drafted leads or follow-ups due, add ONE heads_up line with counts by track (e.g. "4 client drafts and 2 sponsor follow-ups waiting"). Don't list each lead.`

  try {
    const brief = await claudeJSON<Brief>({
      system,
      user: `Today's data:\n${JSON.stringify(context, null, 2)}`,
      schema: BRIEF_SCHEMA,
    })

    const { error } = await supabase
      .from('briefs')
      .upsert({ user_id: userId, brief_date: today, content: brief }, { onConflict: 'user_id,brief_date' })
    if (error) return json({ error: error.message }, 500)

    return json(brief)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 502)
  }
})