// Content planner. Three modes:
//   month: draft next month's plan and posts (status draft / idea: nothing is scheduled until Ivan approves)
//   week:  write shots for approved posts filming in the next 14 days, plus everyday clips, and put them on days
//   roll:  move missed shots to the next day that still works (no Claude call)
// Claude writes the ideas; _shared/content.ts decides what is allowed. Nothing is ever published.
// Cron runs use the service role, which bypasses RLS: every query filters by userId.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { cors, json } from '../_shared/http.ts'
import { type Caller, getCaller } from '../_shared/auth.ts'
import { claudeJSON } from '../_shared/claude.ts'
import { trainingByDay } from '../_shared/intervals.ts'
import { learningsFor } from '../_shared/learnings.ts'
import { addDays } from '../_shared/scheduler.ts'
import {
  CLIPS_PER_DAY, cleanShots, CONTEXTS, type DraftPost, type Kind, KINDS, type OpenDeliverable, type PlaceShot,
  placeShots, type PlanDay, shapeMonth, SHOTS_PER_KIND, type ShotIdea,
} from '../_shared/content.ts'

// Rows from untyped Supabase queries. Generated database types (backlog) will replace this.
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any

const SHOT_WINDOW = 14
const CLIP_DAYS = 7
const AUDIT_TITLE = 'Monthly content audit with Claude'

const must = <T>(res: { data: T | null; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}
const weekday = (date: string) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
const nextMonthStart = (today: string) => {
  const [y, m] = today.split('-').map(Number)
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)
}

const SHARED_RULES = `Rules you always follow:
- Training comes first. Never suggest moving, shortening or changing a workout.
- Never ask Ivan to film while riding in a group, in traffic or on a descent. Film before, after, or stopped.
- Only use events, places, people, sponsors and products that appear in the data. Never invent plans or friends. Write "a friend" if a person is needed.
- Suggest real moments from his actual days, not staged ones.
- Follow the plan's direction, formats and rules exactly.
- Voice for hooks and captions: laid back, upbeat, dry humor, honest about bad days, never salesy. No hyphens in prose. No emojis.`

const nullable = (type: string) => ({ type: [type, 'null'] })

// ───────── Days: training, trips, notes ─────────

async function planDays(c: Caller, from: string, to: string) {
  const { supabase, userId } = c
  const [training, trips, notes] = await Promise.all([
    trainingByDay(from, to),
    supabase.from('trips').select('name, destination, start_date, end_date')
      .eq('user_id', userId).lte('start_date', to).gte('end_date', from),
    supabase.from('day_hours').select('date, minutes, note').eq('user_id', userId).gte('date', from).lte('date', to),
  ])
  const tripRows = must(trips) as Row[]
  const noteRows = new Map((must(notes) as Row[]).map((n) => [n.date, n]))

  const days: PlanDay[] = []
  const detail: Row[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const t = training.get(d)
    const trip = tripRows.find((x) => x.start_date <= d && x.end_date >= d)
    days.push({ date: d, load: t?.load ?? 0, race: t?.race ?? false, trip: !!trip })
    detail.push({
      date: d,
      weekday: weekday(d),
      workouts: t?.workouts ?? [],
      load: t?.load ?? 0,
      race: t?.race ?? false,
      hard_day: (t?.load ?? 0) >= 100,
      trip: trip ? `${trip.name} (${trip.destination ?? ''})` : null,
      note: noteRows.get(d)?.note ?? null,
    })
  }
  return { days, detail }
}

// ───────── month ─────────

const MONTH_SCHEMA = {
  type: 'object',
  properties: {
    direction: { type: 'string' },
    formats: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, description: { type: 'string' } },
        required: ['name', 'description'],
        additionalProperties: false,
      },
    },
    rules: { type: 'array', items: { type: 'string' } },
    notes: { type: 'array', items: { type: 'string' } },
    posts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          kind: { type: 'string', enum: KINDS },
          format: nullable('string'),
          hook: { type: 'string' },
          concept: { type: 'string' },
          ending: { type: 'string' },
          caption: { type: 'string' },
          film_by: { type: 'string' },
          post_on: { type: 'string' },
          sponsor_id: nullable('string'),
          deliverable_id: nullable('string'),
        },
        required: ['title', 'kind', 'format', 'hook', 'concept', 'ending', 'caption', 'film_by', 'post_on', 'sponsor_id', 'deliverable_id'],
        additionalProperties: false,
      },
    },
  },
  required: ['direction', 'formats', 'rules', 'notes', 'posts'],
  additionalProperties: false,
}

type MonthDraft = {
  direction: string
  formats: { name: string; description: string }[]
  rules: string[]
  notes: string[]
  posts: Partial<DraftPost>[]
}

/** One 30 minute audit task on the 28th, never two */
async function ensureAuditTask(c: Caller) {
  const { supabase, userId, today } = c
  const due = today.slice(0, 8) + '28' < today ? today : today.slice(0, 8) + '28'
  const existing = must(await supabase.from('tasks').select('id')
    .eq('user_id', userId).eq('title', AUDIT_TITLE).gte('due_date', today.slice(0, 8) + '01').lte('due_date', addDays(today.slice(0, 8) + '28', 4)))
  if ((existing as Row[]).length) return false
  must(await supabase.from('tasks').insert({
    user_id: userId, title: AUDIT_TITLE, area: 'racing', est_minutes: 30, due_date: due,
  }).select('id'))
  return true
}

async function month(c: Caller) {
  const { supabase, userId, today } = c
  const monthStart = nextMonthStart(today)
  const monthEnd = nextMonthStart(monthStart)
  const ym = monthStart.slice(0, 7)
  const auditAdded = await ensureAuditTask(c)

  const existing = must(await supabase.from('content_plans').select('id, status')
    .eq('user_id', userId).eq('month', monthStart).maybeSingle()) as Row | null
  if (existing) {
    return { mode: 'month', month: ym, skipped: true, audit_task_added: auditAdded,
      message: `${ym} already has a ${existing.status} plan. Left it alone.` }
  }

  const [lastPlan, recent, sponsors, deliverables, linked, trips, settings, learned] = await Promise.all([
    supabase.from('content_plans').select('month, direction, formats, rules, review')
      .eq('user_id', userId).eq('status', 'approved').lt('month', monthStart).order('month', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('posts').select('title, kind, format, status, post_on, posted_on, hook, views, likes, comments, shares, saves, avg_watch_seconds, sponsors ( name )')
      .eq('user_id', userId).gte('post_on', addDays(today, -60)).lte('post_on', today).order('post_on'),
    supabase.from('sponsors').select('id, name, support_type, contract_end, content_brief').eq('user_id', userId).order('name'),
    supabase.from('deliverables').select('id, type, due_date, notes, sponsor_id, sponsors ( name )')
      .eq('user_id', userId).neq('status', 'done').in('type', ['post', 'story', 'video'])
      .gte('due_date', monthStart).lt('due_date', monthEnd).order('due_date'),
    supabase.from('posts').select('deliverable_id').eq('user_id', userId).not('deliverable_id', 'is', null),
    supabase.from('trips').select('name, destination, start_date, end_date')
      .eq('user_id', userId).lt('start_date', monthEnd).gte('end_date', monthStart),
    supabase.from('settings').select('about_me').eq('user_id', userId).single(),
    learningsFor(supabase as SupabaseClient, userId, ['content']),
  ])

  const taken = new Set((must(linked) as Row[]).map((p) => p.deliverable_id))
  const open: OpenDeliverable[] = (must(deliverables) as Row[])
    .filter((d) => !taken.has(d.id))
    .map((d) => ({ id: d.id, sponsor_id: d.sponsor_id, sponsor_name: d.sponsors?.name ?? 'Sponsor', type: d.type, due_date: d.due_date }))
  const sponsorRows = must(sponsors) as Row[]

  const system = `You are Ivan Sippy's content planner. Ivan is an elite XCO/XCC and cyclocross racer in Durango, CO. You draft next month's Instagram plan for him to audit and approve. You never publish anything.

Draft:
- direction: what the month is about and the tone, in a few sentences. Build on last month's review.
- formats: his repeatable series. Keep the ones that worked, drop or change the ones that didn't.
- rules: standing rules for the month (keep last month's unless the review says otherwise).
- posts: about 4 reels and 2 carousels, no more than 2 feed posts (reel, carousel, photo) in any Monday to Sunday week. Spread them out. At least half the posts have no sponsor.
- Every open deliverable listed gets its own post with that deliverable_id, posted on or before its due date, following the sponsor's content brief.
- film_by is the last day to film, at least 2 days before post_on so there is time to edit.
- Each post: a title, a one line hook for the first second, the concept, how it ends, and a caption.
- Dates must be inside ${ym}. Use only sponsor_id and deliverable_id values from the data, otherwise null.
- notes: anything Ivan should know, like a deliverable that makes the sponsor balance impossible.

${SHARED_RULES}${learned}`

  const user = JSON.stringify({
    today,
    month: ym,
    about_me: must(settings).about_me,
    last_approved_plan: maybeData(lastPlan),
    posts_last_60_days: must(recent),
    sponsors: sponsorRows,
    open_deliverables: open,
    trips: must(trips),
  })

  const draft = await claudeJSON<MonthDraft>({ system, user, schema: MONTH_SCHEMA, maxTokens: 24000 })
  const { posts, notes } = shapeMonth(draft.posts, open, {
    monthStart, monthEnd, today, sponsorIds: new Set(sponsorRows.map((s) => s.id)),
  })
  const allNotes = [...draft.notes, ...notes].filter(Boolean)

  const plan = must(await supabase.from('content_plans').insert({
    user_id: userId,
    month: monthStart,
    direction: draft.direction + (allNotes.length ? `\n\nPlanner notes:\n${allNotes.map((n) => `- ${n}`).join('\n')}` : ''),
    formats: draft.formats,
    rules: draft.rules,
    status: 'draft',
  }).select('id').single()) as Row

  if (posts.length) {
    must(await supabase.from('posts').insert(posts.map((p) => ({ ...p, user_id: userId, plan_id: plan.id, status: 'idea' }))).select('id'))
  }
  return { mode: 'month', month: ym, plan_id: plan.id, posts: posts.length, notes: allNotes, audit_task_added: auditAdded }
}

function maybeData<T>(res: { data: T | null; error: { message: string } | null }) {
  if (res.error) throw new Error(res.error.message)
  return res.data
}

// ───────── week ─────────

const SHOT_ITEMS = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      description: { type: 'string' },
      tip: nullable('string'),
      context: { type: 'string', enum: CONTEXTS },
      preferred_day: nullable('string'),
    },
    required: ['description', 'tip', 'context', 'preferred_day'],
    additionalProperties: false,
  },
}
const WEEK_SCHEMA = {
  type: 'object',
  properties: {
    posts: {
      type: 'array',
      items: {
        type: 'object',
        properties: { post_id: { type: 'string' }, shots: SHOT_ITEMS },
        required: ['post_id', 'shots'],
        additionalProperties: false,
      },
    },
    everyday: {
      type: 'array',
      items: {
        type: 'object',
        properties: { date: { type: 'string' }, clips: SHOT_ITEMS },
        required: ['date', 'clips'],
        additionalProperties: false,
      },
    },
  },
  required: ['posts', 'everyday'],
  additionalProperties: false,
}
type WeekIdeas = { posts: { post_id: string; shots: Partial<ShotIdea>[] }[]; everyday: { date: string; clips: Partial<ShotIdea>[] }[] }

async function week(c: Caller) {
  const { supabase, userId, today } = c
  const last = addDays(today, SHOT_WINDOW - 1)
  const clipFrom = addDays(today, 1)
  const clipTo = addDays(today, CLIP_DAYS)

  const [postsRes, shotsRes, captured, plans, settings, learned, { days, detail }] = await Promise.all([
    supabase.from('posts').select('id, title, kind, format, hook, concept, ending, film_by, post_on, plan_id, sponsor_id, sponsors ( name, content_brief )')
      .eq('user_id', userId).eq('status', 'planned').is('hold_reason', null)
      .gte('film_by', today).lte('film_by', last).not('post_on', 'is', null),
    supabase.from('shots').select('id, post_id, context, shoot_from, shoot_by, scheduled_for, status, pinned')
      .eq('user_id', userId).or(`scheduled_for.gte.${today},scheduled_for.is.null`).neq('status', 'skipped'),
    supabase.from('shots').select('description, captured_at').eq('user_id', userId).eq('status', 'captured')
      .gte('captured_at', addDays(today, -21)),
    supabase.from('content_plans').select('id, month, direction, formats, rules').eq('user_id', userId).eq('status', 'approved')
      .gte('month', addDays(today, -31)).lte('month', last),
    supabase.from('settings').select('about_me').eq('user_id', userId).single(),
    learningsFor(supabase as SupabaseClient, userId, ['content']),
    planDays(c, today, last),
  ])

  const posts = must(postsRes) as Row[]
  const shots = must(shotsRes) as Row[]
  const shotsByPost = new Map<string, Row[]>()
  for (const s of shots) if (s.post_id) shotsByPost.set(s.post_id, [...(shotsByPost.get(s.post_id) ?? []), s])
  const allShotCounts = new Map<string, number>()
  if (posts.length) {
    const counts = must(await supabase.from('shots').select('post_id').eq('user_id', userId).in('post_id', posts.map((p) => p.id))) as Row[]
    for (const s of counts) allShotCounts.set(s.post_id, (allShotCounts.get(s.post_id) ?? 0) + 1)
  }
  const needShots = posts.filter((p) => !allShotCounts.get(p.id))

  const clipCount = new Map<string, number>()
  for (const s of shots) {
    if (!s.post_id && s.scheduled_for >= clipFrom && s.scheduled_for <= clipTo) {
      clipCount.set(s.scheduled_for, (clipCount.get(s.scheduled_for) ?? 0) + 1)
    }
  }
  const clipNeeds = detail
    .filter((d) => d.date >= clipFrom && d.date <= clipTo)
    .map((d) => ({ date: d.date, clips: Math.max(0, CLIPS_PER_DAY - (clipCount.get(d.date) ?? 0)) }))
    .filter((d) => d.clips > 0)

  // Ask Claude only when there is something to write
  let ideas: WeekIdeas = { posts: [], everyday: [] }
  if (needShots.length || clipNeeds.length) {
    const system = `You are Ivan Sippy's content planner. Ivan is an elite XCO/XCC and cyclocross racer in Durango, CO. You turn approved posts into specific shots he films himself with a phone, and suggest everyday clips for Stories. You never publish anything.

Shots:
- For each post listed under posts_needing_shots, write the number of shots given (reels need a sequence that tells the post's story from hook to ending; carousels need distinct frames).
- Each shot is one clear action he can film alone with a phone in under 30 seconds. Good: "Bottles lined up on the counter before the ride, from above." Bad: "Capture the vibe of the morning."
- tip: one short line on how to get it, or null.
- context: where it happens (home, training, work, travel, race, outdoors, any).
- preferred_day: the best day from the days list, on or before the post's film_by. Pick days where the shot fits naturally around that day's training and plans.
- Hard days (hard_day true): only home, work or any shots, or one training shot before or after the ride.
- Race days: at most 1 shot, before or after the race, never during.
- travel shots only on trip days; home and work shots never on trip days.
- Don't repeat recently captured shots.

Everyday clips: for each date under everyday_needed, write that many small real moments from that day for Stories, fitting its training and plans.

${SHARED_RULES}${learned}`

    const user = JSON.stringify({
      today,
      about_me: must(settings).about_me,
      approved_plans: must(plans),
      days: detail,
      posts_needing_shots: needShots.map((p) => ({
        post_id: p.id, title: p.title, kind: p.kind, format: p.format, hook: p.hook, concept: p.concept, ending: p.ending,
        film_by: p.film_by, post_on: p.post_on, sponsor: p.sponsors?.name ?? null, sponsor_brief: p.sponsors?.content_brief ?? null,
        shots_to_write: `${SHOTS_PER_KIND[p.kind as Kind][0]} to ${SHOTS_PER_KIND[p.kind as Kind][1]}`,
      })),
      everyday_needed: clipNeeds,
      recently_captured: must(captured),
    })
    ideas = await claudeJSON<WeekIdeas>({ system, user, schema: WEEK_SCHEMA, maxTokens: 20000 })
  }

  // New shots from Claude, validated in code
  type NewShot = PlaceShot & { description: string; tip: string | null; sort: number }
  const fresh: NewShot[] = []
  const needIds = new Map(needShots.map((p) => [p.id, p]))
  for (const group of ideas.posts) {
    const post = needIds.get(group.post_id)
    if (!post) continue
    needIds.delete(group.post_id)
    cleanShots(group.shots, SHOTS_PER_KIND[post.kind as Kind][1]).forEach((s, i) =>
      fresh.push({
        id: `new:${post.id}:${i}`, post_id: post.id, context: s.context, shoot_from: today, shoot_by: post.film_by,
        scheduled_for: null, fixed: false, preferred: s.preferred_day, description: s.description, tip: s.tip, sort: i,
      })
    )
  }
  const clipNeed = new Map(clipNeeds.map((d) => [d.date, d.clips]))
  for (const group of ideas.everyday) {
    const n = clipNeed.get(group.date)
    if (!n) continue
    clipNeed.delete(group.date)
    cleanShots(group.clips, n).forEach((s, i) =>
      fresh.push({
        id: `clip:${group.date}:${i}`, post_id: null, context: s.context, shoot_from: group.date, shoot_by: group.date,
        scheduled_for: null, fixed: false, preferred: group.date, description: s.description, tip: s.tip, sort: 100 + i,
      })
    )
  }

  // Existing todo shots of these posts that aren't pinned get placed again; everything else holds its day
  const postIds = new Set(posts.map((p) => p.id))
  const existing: PlaceShot[] = shots.map((s) => ({
    id: s.id, post_id: s.post_id, context: s.context, shoot_from: s.shoot_from, shoot_by: s.shoot_by,
    scheduled_for: s.scheduled_for,
    fixed: !(s.status === 'todo' && !s.pinned && s.post_id && postIds.has(s.post_id)),
    // Stay on the current day unless a rule now forbids it (new training, a trip), so plans don't shuffle
    preferred: s.scheduled_for,
  }))
  const placed = placeShots([...existing, ...fresh], days, today)

  const inserts = fresh
    .filter((s) => s.post_id || placed.get(s.id)) // a clip with no allowed day is simply not added
    .map((s) => ({
      user_id: userId, post_id: s.post_id, description: s.description, tip: s.tip, context: s.context,
      shoot_from: s.shoot_from, shoot_by: s.shoot_by, scheduled_for: placed.get(s.id) ?? null, sort: s.sort,
    }))
  if (inserts.length) must(await supabase.from('shots').insert(inserts).select('id'))

  const moved = existing.filter((s) => !s.fixed && placed.get(s.id) !== s.scheduled_for)
  await Promise.all(moved.map(async (s) =>
    must(await supabase.from('shots').update({ scheduled_for: placed.get(s.id) ?? null })
      .eq('id', s.id).eq('user_id', userId).select('id'))
  ))

  const atRisk = await markRisk(supabase, userId, [...postIds])
  return {
    mode: 'week',
    posts_planned: needShots.length,
    shots_added: inserts.filter((s) => s.post_id).length,
    clips_added: inserts.filter((s) => !s.post_id).length,
    shots_moved: moved.length,
    at_risk_posts: atRisk,
    claude_called: needShots.length > 0 || clipNeeds.length > 0,
  }
}

/** A post is at risk when any of its todo shots has no day. Returns the titles at risk. */
async function markRisk(supabase: SupabaseClient, userId: string, postIds: string[]) {
  if (!postIds.length) return []
  const rows = must(await supabase.from('shots').select('post_id, status, scheduled_for')
    .eq('user_id', userId).in('post_id', postIds)) as Row[]
  const risky = new Set(rows.filter((s) => s.status === 'todo' && !s.scheduled_for).map((s) => s.post_id))
  const ids = { yes: postIds.filter((id) => risky.has(id)), no: postIds.filter((id) => !risky.has(id)) }
  const [yes] = await Promise.all([
    ids.yes.length
      ? supabase.from('posts').update({ at_risk: true }).eq('user_id', userId).in('id', ids.yes).select('title')
      : { data: [], error: null },
    ids.no.length
      ? supabase.from('posts').update({ at_risk: false }).eq('user_id', userId).in('id', ids.no).eq('at_risk', true).select('id')
      : { data: [], error: null },
  ])
  return (must(yes) as Row[]).map((p) => p.title)
}

// ───────── roll ─────────

async function roll(c: Caller) {
  const { supabase, userId, today } = c

  // Everyday clips don't roll over
  const skipped = must(await supabase.from('shots').update({ status: 'skipped' })
    .eq('user_id', userId).is('post_id', null).eq('status', 'todo').lt('scheduled_for', today).select('id')) as Row[]

  const missed = must(await supabase.from('shots')
    .select('id, post_id, context, shoot_from, shoot_by, scheduled_for, posts!inner ( status, hold_reason )')
    .eq('user_id', userId).eq('status', 'todo').not('post_id', 'is', null)
    .or(`scheduled_for.lt.${today},scheduled_for.is.null`)
    .eq('posts.status', 'planned').is('posts.hold_reason', null)) as Row[]

  if (!missed.length) return { mode: 'roll', clips_skipped: skipped.length, moved: 0, at_risk_posts: [] }

  const lastNeeded = missed.reduce((m, s) => (s.shoot_by && s.shoot_by > m ? s.shoot_by : m), today)
  const horizon = lastNeeded > addDays(today, 60) ? addDays(today, 60) : lastNeeded
  const [{ days }, upcoming] = await Promise.all([
    planDays(c, today, horizon),
    supabase.from('shots').select('id, post_id, context, scheduled_for')
      .eq('user_id', userId).neq('status', 'skipped').gte('scheduled_for', today).lte('scheduled_for', horizon),
  ])
  const fixed: PlaceShot[] = (must(upcoming) as Row[]).map((s) => ({
    id: s.id, post_id: s.post_id, context: s.context, shoot_from: null, shoot_by: null, scheduled_for: s.scheduled_for, fixed: true,
  }))
  const movable: PlaceShot[] = missed.map((s) => ({
    id: s.id, post_id: s.post_id, context: s.context, shoot_from: s.shoot_from, shoot_by: s.shoot_by,
    scheduled_for: null, fixed: false,
  }))
  const placed = placeShots([...fixed, ...movable], days, today)

  // A missed pinned shot was Ivan's choice for a day that has passed: it moves like the rest and is unpinned
  await Promise.all(movable.map(async (s) =>
    must(await supabase.from('shots').update({ scheduled_for: placed.get(s.id) ?? null, pinned: false })
      .eq('id', s.id).eq('user_id', userId).select('id'))
  ))

  const atRisk = await markRisk(supabase, userId, [...new Set(movable.map((s) => s.post_id!))])
  return {
    mode: 'roll',
    clips_skipped: skipped.length,
    moved: movable.filter((s) => placed.get(s.id)).length,
    no_day_left: movable.filter((s) => !placed.get(s.id)).length,
    at_risk_posts: atRisk,
  }
}

// ───────── entry ─────────

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  // getCaller reads the body for app calls, so read mode from a copy first
  const body = await req.clone().json().catch(() => ({}))
  const mode = body?.mode
  if (!['month', 'week', 'roll'].includes(mode)) return json({ error: 'mode must be month, week or roll' }, 400)

  const caller = await getCaller(req)
  if (caller instanceof Response) return caller

  try {
    const result = mode === 'month' ? await month(caller) : mode === 'week' ? await week(caller) : await roll(caller)
    return json(result)
  } catch (e) {
    console.error(`content-plan ${mode} failed:`, (e as Error).message)
    return json({ error: (e as Error).message }, 500)
  }
})
