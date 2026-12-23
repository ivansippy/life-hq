import type { McpServer } from '@modelcontextprotocol/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { addDays } from '../_shared/scheduler.ts'
import { registerContentTools } from './content_tools.ts'
import { registerCrmTools } from './crm_tools.ts'

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
const denverToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Denver' })
const ok = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })
const READ = { readOnlyHint: true }

const Account = z.enum(['racing', 'personal'])
// Same defaults as the app: sponsor money and race costs are racing, the rest personal
const incomeAccount = (source: string) => (source === 'sponsor' ? 'racing' : 'personal')
const expenseAccount = (category: string, onTrip: boolean) =>
  onTrip || ['entry_fees', 'equipment', 'travel', 'lodging'].includes(category) ? 'racing' : 'personal'

const monthBounds = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return { start: `${ym}-01`, end: new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10) }
}

export function registerTools(server: McpServer, supabase: SupabaseClient, authHeader: string) {
  // Unwrap a Supabase result or throw, so Claude sees the real error message.
  // data is only null on error, or from maybeSingle() with no row: wrap those in maybe().
  const must = <T>(res: { data: T | null; error: { message: string } | null }): T => {
    if (res.error) throw new Error(res.error.message)
    return res.data as T
  }
  const maybe = <T>(res: { data: T | null; error: { message: string } | null }): T | null => {
    if (res.error) throw new Error(res.error.message)
    return res.data
  }
  const userId = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not signed in')
    return user.id
  }

  // ───────── Read ─────────

  server.registerTool('get_profile', {
    description: "Ivan's About Me profile, daily work capacity (minutes) and monthly income target.",
    inputSchema: z.object({}),
    annotations: READ,
  }, async () =>
    ok(must(await supabase.from('settings').select('about_me, weekday_minutes, weekend_minutes, monthly_target').single())))

  server.registerTool('get_today', {
    description:
      'Snapshot of one day (default today, Denver time): scheduled tasks, at-risk tasks, sponsor deliverables due within 7 days, shots to film that day, posts going out that day, at-risk posts, month income vs target, next trip, and the morning brief if one exists.',
    inputSchema: z.object({ date: DateStr.optional() }),
    annotations: READ,
  }, async ({ date }) => {
    const day = date ?? denverToday()
    const { start, end } = monthBounds(day.slice(0, 7))
    const [tasks, atRisk, deliverables, income, settings, trip, brief, shots, postsToday, riskyPosts] = await Promise.all([
      supabase.from('tasks').select('id, title, area, est_minutes, done, at_risk, due_date, projects ( name )').eq('scheduled_for', day),
      supabase.from('tasks').select('id, title, due_date, scheduled_for').eq('at_risk', true).eq('done', false),
      supabase.from('deliverables').select('id, type, due_date, status, notes, sponsors ( name )')
        .neq('status', 'done').not('due_date', 'is', null).lte('due_date', addDays(day, 7)).order('due_date'),
      supabase.from('income').select('amount').gte('received_on', start).lt('received_on', end),
      supabase.from('settings').select('monthly_target').single(),
      supabase.from('trips').select('id, name, destination, start_date, end_date, budget')
        .gte('end_date', day).order('start_date').limit(1).maybeSingle(),
      supabase.from('briefs').select('content').eq('brief_date', day).maybeSingle(),
      supabase.from('shots')
        .select('id, description, tip, context, shoot_by, status, pinned, posts ( title, kind, hold_reason )')
        .eq('scheduled_for', day).order('sort'),
      supabase.from('posts').select('id, title, kind, status, caption, sponsors ( name )').eq('post_on', day)
        .not('status', 'in', '(idea,skipped)'),
      supabase.from('posts').select('id, title, kind, status, film_by, post_on').eq('at_risk', true)
        .not('status', 'in', '(posted,skipped)'),
    ])
    return ok({
      date: day,
      tasks: must(tasks),
      at_risk: must(atRisk),
      deliverables_next_7_days: must(deliverables),
      money: {
        earned_this_month: must(income).reduce((sum: number, r: { amount: number | string }) => sum + Number(r.amount), 0),
        monthly_target: Number(must(settings).monthly_target),
      },
      next_trip: maybe(trip),
      brief: maybe(brief)?.content ?? null,
      // Shots of posts on hold are left out: those posts aren't being made right now
      shots_to_film: (must(shots) as unknown as { posts: { hold_reason: string | null } | null }[])
        .filter((x) => !x.posts?.hold_reason),
      posts_today: must(postsToday),
      at_risk_posts: must(riskyPosts),
    })
  })

  server.registerTool('list_tasks', {
    description: 'List tasks (default: open). Filter by area, project, or scheduled date range.',
    inputSchema: z.object({
      status: z.enum(['open', 'done', 'all']).default('open'),
      area: z.enum(['racing', 'work']).optional(),
      project_id: z.uuid().optional(),
      scheduled_from: DateStr.optional(),
      scheduled_to: DateStr.optional(),
      limit: z.number().int().min(1).max(200).default(50),
    }),
    annotations: READ,
  }, async (a) => {
    let q = supabase.from('tasks')
      .select('id, title, area, est_minutes, due_date, scheduled_for, done, at_risk, pinned, deliverable_id, projects ( id, name )')
    if (a.status !== 'all') q = q.eq('done', a.status === 'done')
    if (a.area) q = q.eq('area', a.area)
    if (a.project_id) q = q.eq('project_id', a.project_id)
    if (a.scheduled_from) q = q.gte('scheduled_for', a.scheduled_from)
    if (a.scheduled_to) q = q.lte('scheduled_for', a.scheduled_to)
    return ok(must(await q.order('scheduled_for', { nullsFirst: false }).limit(a.limit)))
  })

  server.registerTool('list_projects', {
    description: 'Active freelance projects with client, deadline, quoted amount, open task count and remaining estimated hours.',
    inputSchema: z.object({}),
    annotations: READ,
  }, async () => {
    const rows = must(await supabase.from('projects')
      .select('id, name, deadline, quoted_amount, clients ( id, name ), tasks ( est_minutes, done )')
      .eq('status', 'active').order('deadline', { nullsFirst: false }))
    type ProjectRow = { tasks: { est_minutes: number | null; done: boolean }[] }
    return ok(rows.map((p: ProjectRow) => {
      const open = p.tasks.filter((t) => !t.done)
      return {
        ...p,
        tasks: undefined,
        open_tasks: open.length,
        remaining_hours: +(open.reduce((s: number, t) => s + (t.est_minutes ?? 0), 0) / 60).toFixed(2),
      }
    }))
  })

  server.registerTool('list_sponsors', {
    description: 'Sponsors with support type, cash/product value, contract end, and their deliverables (open only unless include_done).',
    inputSchema: z.object({ include_done: z.boolean().default(false) }),
    annotations: READ,
  }, async ({ include_done }) => {
    const rows = must(await supabase.from('sponsors')
      .select('id, name, support_type, cash_value, product_value, contract_end, deliverables ( id, type, due_date, status, notes )')
      .order('name'))
    return ok(include_done ? rows : rows.map((s: { deliverables: { status: string }[] }) => ({
      ...s, deliverables: s.deliverables.filter((d) => d.status !== 'done'),
    })))
  })

  server.registerTool('get_money', {
    description: 'Income and expense entries for a month (YYYY-MM, default this month) with totals, the monthly target, and current racing and personal bank balances.',
    inputSchema: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }),
    annotations: READ,
  }, async ({ month }) => {
    const ym = month ?? denverToday().slice(0, 7)
    const { start, end } = monthBounds(ym)
    const [inc, exp, s] = await Promise.all([
      supabase.from('income').select('id, source_type, memo, amount, received_on, account').gte('received_on', start).lt('received_on', end).order('received_on'),
      supabase.from('expenses').select('id, category, memo, amount, spent_on, trip_id, account').gte('spent_on', start).lt('spent_on', end).order('spent_on'),
      supabase.from('settings').select('monthly_target').single(),
    ])
    const income = must(inc), expenses = must(exp)
    const sum = (rows: { amount: number | string }[]) => rows.reduce((t, r) => t + Number(r.amount), 0)

    // Each account: latest checkpoint plus income minus expenses logged after it
    const cps = must(await supabase.from('account_balances').select('account, balance, created_at')
      .order('created_at', { ascending: false }).limit(50)) as { account: string; balance: number; created_at: string }[]
    const balances = await Promise.all((['racing', 'personal'] as const).map(async (account) => {
      const cp = cps.find((c) => c.account === account)
      if (!cp) return { account, balance: null, note: 'not set yet' }
      const [i, e] = await Promise.all([
        supabase.from('income').select('amount').eq('account', account).gt('created_at', cp.created_at),
        supabase.from('expenses').select('amount').eq('account', account).gt('created_at', cp.created_at),
      ])
      return { account, balance: Number(cp.balance) + sum(must(i)) - sum(must(e)), set_at: cp.created_at }
    }))

    return ok({
      month: ym,
      balances,
      earned: sum(income), spent: sum(expenses), net: sum(income) - sum(expenses),
      monthly_target: Number(must(s).monthly_target),
      income, expenses,
    })
  })

  server.registerTool('list_trips', {
    description: 'Upcoming trips (and past ones if include_past) with budget and total spent.',
    inputSchema: z.object({ include_past: z.boolean().default(false) }),
    annotations: READ,
  }, async ({ include_past }) => {
    let q = supabase.from('trips').select('id, name, destination, start_date, end_date, budget, notes, expenses ( amount )')
    if (!include_past) q = q.gte('end_date', denverToday())
    const rows = must(await q.order('start_date'))
    return ok(rows.map((t: { expenses: { amount: number | string }[] }) => ({
      ...t, expenses: undefined,
      spent: t.expenses.reduce((s: number, x) => s + Number(x.amount), 0),
    })))
  })

  // ───────── Write ─────────

  server.registerTool('update_profile', {
    description:
      "Update Life HQ settings. about_me is what the planner and morning brief read about Ivan: keep it accurate, current and work/training focused, and leave out sensitive personal details. It REPLACES the whole text, so read get_profile first and send the full updated version.",
    inputSchema: z.object({
      about_me: z.string().max(20000).optional(),
      weekday_hours: z.number().min(0).max(12).optional(),
      weekend_hours: z.number().min(0).max(12).optional(),
      monthly_target: z.number().min(0).optional(),
    }),
  }, async (a) => {
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (a.about_me !== undefined) patch.about_me = a.about_me
    if (a.weekday_hours !== undefined) patch.weekday_minutes = Math.round(a.weekday_hours * 60)
    if (a.weekend_hours !== undefined) patch.weekend_minutes = Math.round(a.weekend_hours * 60)
    if (a.monthly_target !== undefined) patch.monthly_target = a.monthly_target
    return ok(must(await supabase.from('settings').update(patch).eq('user_id', await userId())
      .select('about_me, weekday_minutes, weekend_minutes, monthly_target').single()))
  })

  server.registerTool('create_project', {
    description: 'Create a freelance project. Reuses the client if one with this name exists, otherwise creates it.',
    inputSchema: z.object({
      client_name: z.string().min(1).max(200),
      project_name: z.string().min(1).max(200),
      deadline: DateStr.optional(),
      quoted_amount: z.number().min(0).optional(),
    }),
  }, async (a) => {
    const existing = must(await supabase.from('clients').select('id, name').ilike('name', a.client_name).limit(1))
    let clientId: string | undefined = existing[0]?.id
    if (!clientId) {
      const { data, error } = await supabase.from('clients').insert({ name: a.client_name }).select('id').single()
      if (error || !data) throw new Error(error?.message ?? 'Client was not created')
      clientId = (data as { id: string }).id
    }
    const project = must(await supabase.from('projects').insert({
      client_id: clientId, name: a.project_name,
      deadline: a.deadline ?? null, quoted_amount: a.quoted_amount ?? null,
    }).select('id, name, deadline').single())
    return ok({ client_id: clientId, client_reused: !!existing[0], project })
  })

  server.registerTool('add_tasks', {
    description:
      'Add tasks. For project work pass project_id and give every task est_minutes (15-240 works best) so the scheduler can place it. Call replan_schedule afterwards.',
    inputSchema: z.object({
      project_id: z.uuid().optional(),
      tasks: z.array(z.object({
        title: z.string().min(1).max(200),
        est_minutes: z.number().int().min(5).max(480).optional(),
        due_date: DateStr.optional(),
        area: z.enum(['work', 'racing']).default('work'),
      })).min(1).max(30),
    }),
  }, async ({ project_id, tasks }) =>
    ok(must(await supabase.from('tasks')
      .insert(tasks.map((t) => ({ ...t, project_id: project_id ?? null })))
      .select('id, title, est_minutes, due_date'))))

  server.registerTool('update_task', {
    description:
      'Change a task: mark done, rename, re-estimate, change due date, or move it to a day. Moving a task without pinned=true lets the next replan move it again.',
    inputSchema: z.object({
      id: z.uuid(),
      title: z.string().min(1).max(200).optional(),
      done: z.boolean().optional(),
      est_minutes: z.number().int().min(5).max(480).nullable().optional(),
      due_date: DateStr.nullable().optional(),
      scheduled_for: DateStr.nullable().optional(),
      pinned: z.boolean().optional(),
    }),
  }, async ({ id, ...fields }) => {
    if (Object.keys(fields).length === 0) throw new Error('Nothing to update')
    return ok(must(await supabase.from('tasks').update(fields).eq('id', id)
      .select('id, title, est_minutes, due_date, scheduled_for, pinned, done').single()))
  })

  server.registerTool('add_deliverable', {
    description: "Add a sponsor deliverable. A matching task is created automatically. sponsor_name can be partial (e.g. 'vittoria').",
    inputSchema: z.object({
      sponsor_name: z.string().min(1),
      type: z.enum(['post', 'story', 'video', 'appearance', 'report']),
      due_date: DateStr.optional(),
      notes: z.string().max(500).optional(),
    }),
  }, async (a) => {
    const matches = must(await supabase.from('sponsors').select('id, name').ilike('name', `%${a.sponsor_name}%`))
    if (matches.length !== 1) {
      const all = must(await supabase.from('sponsors').select('name'))
      throw new Error(
        `${matches.length === 0 ? 'No sponsor matches' : 'Several sponsors match'} "${a.sponsor_name}". Sponsors: ${all.map((s: { name: string }) => s.name).join(', ')}`,
      )
    }
    const row = must(await supabase.from('deliverables').insert({
      sponsor_id: matches[0].id, type: a.type, due_date: a.due_date ?? null, notes: a.notes ?? null,
    }).select('id, type, due_date').single())
    return ok({ sponsor: matches[0].name, deliverable: row, note: 'Matching task created automatically.' })
  })

  server.registerTool('log_income', {
    description:
      'Log money received. account is which bank account it went into; leave it out to default (sponsor money to racing, everything else to personal). It raises that account balance.',
    inputSchema: z.object({
      amount: z.number().positive(),
      source_type: z.enum(['job', 'client', 'sponsor', 'other']),
      memo: z.string().max(200).optional(),
      received_on: DateStr.optional(),
      account: Account.optional(),
    }),
  }, async (a) =>
    ok(must(await supabase.from('income').insert({
      amount: a.amount, source_type: a.source_type, memo: a.memo ?? null,
      received_on: a.received_on ?? denverToday(),
      account: a.account ?? incomeAccount(a.source_type),
    }).select('id, amount, source_type, received_on, account').single())))

  server.registerTool('log_expense', {
    description:
      'Log an expense, optionally attached to a trip (use list_trips for the id). account is which bank account paid; leave it out to default (trip, entry fee, equipment, travel and lodging costs to racing, the rest to personal). It lowers that account balance.',
    inputSchema: z.object({
      amount: z.number().positive(),
      category: z.enum(['lodging', 'travel', 'food', 'entry_fees', 'equipment', 'other']),
      memo: z.string().min(1).max(200),
      spent_on: DateStr.optional(),
      trip_id: z.uuid().optional(),
      account: Account.optional(),
    }),
  }, async (a) =>
    ok(must(await supabase.from('expenses').insert({
      amount: a.amount, category: a.category, memo: a.memo,
      spent_on: a.spent_on ?? denverToday(), trip_id: a.trip_id ?? null,
      account: a.account ?? expenseAccount(a.category, !!a.trip_id),
    }).select('id, amount, category, spent_on, trip_id, account').single())))

  server.registerTool('set_account_balance', {
    description:
      "Set what Ivan's racing or personal bank account holds right now, when he tells you his actual balance. Saved as a new checkpoint; income and expenses logged afterwards move it. Earlier checkpoints are kept.",
    inputSchema: z.object({
      account: Account,
      balance: z.number(),
      note: z.string().max(120).optional(),
    }),
  }, async (a) =>
    ok(must(await supabase.from('account_balances').insert({
      account: a.account, balance: Math.round(a.balance * 100) / 100, note: a.note ?? null,
    }).select('account, balance, note, created_at').single())))

  server.registerTool('replan_schedule', {
    description:
      "Rebuild Ivan's 2-week work schedule around his training: places open estimated tasks on days by deadline. Pinned tasks stay put.",
    inputSchema: z.object({ date: DateStr.optional() }),
  }, async ({ date }) => {
    // Reuses your plan-schedule function, passing Claude's login token through
    const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/plan-schedule`, {
      method: 'POST',
      headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ today: date ?? denverToday() }),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error ?? `plan-schedule returned ${res.status}`)
    return ok(body)
  })

  // ───────── Day hours ─────────

  const isWeekend = (date: string) => [0, 6].includes(new Date(date + 'T00:00:00Z').getUTCDay())

  server.registerTool('get_day_hours', {
    description:
      "Work hours available on each day (default: the next 14 days). Shows the weekday/weekend default and any hours Ivan set for a specific day, e.g. travel. The scheduler still cuts these on hard training days and races.",
    inputSchema: z.object({ from: DateStr.optional(), to: DateStr.optional() }),
    annotations: READ,
  }, async ({ from, to }) => {
    const start = from ?? denverToday()
    const end = to ?? addDays(start, 13)
    const [settings, rows] = await Promise.all([
      supabase.from('settings').select('weekday_minutes, weekend_minutes').single(),
      supabase.from('day_hours').select('date, minutes, note').gte('date', start).lte('date', end),
    ])
    const s = must(settings)
    const own = new Map(must(rows).map((r: { date: string; minutes: number; note: string | null }) => [r.date, r]))
    const days = []
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const def = isWeekend(d) ? s.weekend_minutes : s.weekday_minutes
      const o = own.get(d)
      days.push({ date: d, minutes: o?.minutes ?? def, default_minutes: def, custom: !!o && (o.minutes !== def || !!o.note), note: o?.note ?? null })
    }
    return ok(days)
  })

  server.registerTool('set_day_hours', {
    description:
      "Set how many minutes of work fit on specific days, e.g. 30 on a travel Monday or 300 on a free Sunday, with a short note. use_default=true puts days back to the weekday/weekend default. Never lower hours to make room for training: the scheduler already protects training. Call replan_schedule afterwards so tasks move.",
    inputSchema: z.object({
      days: z.array(z.object({
        date: DateStr,
        minutes: z.number().int().min(0).max(1440).optional(),
        use_default: z.boolean().optional(),
        note: z.string().max(120).optional(),
      })).min(1).max(31),
    }),
  }, async ({ days }) => {
    type Defaults = { weekday_minutes: number; weekend_minutes: number }
    const s = must<Defaults>(await supabase.from('settings').select('weekday_minutes, weekend_minutes').single())
    const rows = days.map((d) => {
      if (!d.use_default && d.minutes === undefined) throw new Error(`${d.date}: give minutes or use_default`)
      // Going back to the default overwrites the row with the default hours instead of deleting it
      const minutes = d.use_default ? (isWeekend(d.date) ? s.weekend_minutes : s.weekday_minutes) : d.minutes!
      return {
        date: d.date,
        minutes,
        note: d.use_default ? null : d.note?.trim() || null,
        updated_at: new Date().toISOString(),
      }
    })
    return ok(must(await supabase.from('day_hours')
      .upsert(rows, { onConflict: 'user_id,date' })
      .select('date, minutes, note')))
  })

    server.registerTool('list_leads', {
    description:
      'Outreach pipeline leads (client prospects, job leads, sponsor prospects) with research notes and drafted messages. Default: drafted leads plus follow-ups due.',
    inputSchema: z.object({
      track: z.enum(['client', 'job', 'sponsor']).optional(),
      status: z.enum(['new', 'drafted', 'sent', 'replied', 'won', 'passed', 'active']).default('active'),
    }),
    annotations: READ,
  }, async ({ track, status }) => {
    let q = supabase.from('leads')
      .select('id, track, name, contact_name, contact_email, contact_channel, url, why, source_urls, draft_subject, draft_body, status, follow_up_on, notes')
    if (track) q = q.eq('track', track)
    q = status === 'active'
      ? q.or(`status.eq.drafted,status.eq.new,and(status.eq.sent,follow_up_on.lte.${denverToday()})`)
      : q.eq('status', status)
    return ok(must(await q.order('created_at', { ascending: false }).limit(50)))
  })

  server.registerTool('update_lead', {
    description:
      "Update an outreach lead: rewrite its draft, add notes, or change status/follow-up. Drafts must follow Ivan's outreach rules and voice. Never mark a lead 'sent' unless Ivan confirms he sent it.",
    inputSchema: z.object({
      id: z.uuid(),
      draft_subject: z.string().max(300).optional(),
      draft_body: z.string().max(5000).optional(),
      notes: z.string().max(2000).optional(),
      status: z.enum(['new', 'drafted', 'sent', 'replied', 'won', 'passed']).optional(),
      follow_up_on: DateStr.nullable().optional(),
    }),
  }, async ({ id, ...fields }) => {
    if (Object.keys(fields).length === 0) throw new Error('Nothing to update')
    return ok(must(await supabase.from('leads')
      .update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id)
      .select('id, name, status, follow_up_on').single()))
  })
    server.registerTool('get_learnings', {
    description:
      "Life HQ's shared memory: durable things learned about how Ivan works (estimates, voice, what works in outreach, scheduling patterns). Read this before planning, drafting, or giving advice about his work or racing logistics.",
    inputSchema: z.object({
      scope: z.enum(['general', 'planning', 'brief', 'training', 'money',
        'outreach_client', 'outreach_job', 'outreach_sponsor', 'content']).optional(),
      include_proposed: z.boolean().default(false),
    }),
    annotations: READ,
  }, async ({ scope, include_proposed }) => {
    let q = supabase.from('learnings').select('id, scope, insight, evidence, source, status')
    q = include_proposed ? q.in('status', ['active', 'proposed']) : q.eq('status', 'active')
    if (scope) q = q.eq('scope', scope)
    return ok(must(await q.order('scope').order('updated_at', { ascending: false })))
  })

  server.registerTool('add_learning', {
    description:
      "Save a durable, specific, actionable learning to Life HQ's shared memory, so the planner, brief and outreach drafter use it too. Good: 'Ivan's site builds take ~1.5x his estimate.' Bad: vague, one-off, or sensitive personal details. Check get_learnings first to avoid duplicates; update instead.",
    inputSchema: z.object({
      scope: z.enum(['general', 'planning', 'brief', 'training', 'money',
        'outreach_client', 'outreach_job', 'outreach_sponsor', 'content']),
      insight: z.string().min(10).max(500),
      evidence: z.string().max(1000).optional(),
    }),
  }, async (a) =>
    ok(must(await supabase.from('learnings')
      .insert({ ...a, source: 'claude_app', status: 'active' })
      .select('id, scope, insight').single())))

  server.registerTool('update_learning', {
    description: 'Edit a learning, approve a proposed one (status active), or archive one that is outdated or wrong.',
    inputSchema: z.object({
      id: z.uuid(),
      insight: z.string().min(10).max(500).optional(),
      status: z.enum(['active', 'proposed', 'archived']).optional(),
    }),
  }, async ({ id, ...fields }) => {
    if (Object.keys(fields).length === 0) throw new Error('Nothing to update')
    return ok(must(await supabase.from('learnings')
      .update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id)
      .select('id, scope, insight, status').single()))
  })

  // ───────── Inbox (written by the "Life HQ inbox sweep" scheduled task) ─────────

  const INBOX_FIELDS =
    'gmail_thread_id, from_name, from_email, subject, received_at, summary, why, priority, category, draft_body, draft_url, thread_url, needs_decision, status, updated_at'
  const Text = (max: number) => z.string().max(max).nullish()
  // Links end up as <a href> on the Today screen, so only allow https
  const Link = z.string().max(2000)
    .refine((s) => s === '' || s.startsWith('https://'), 'Links must start with https://').nullish()
  const blankToNull = (s: string | null | undefined) => (s == null || s.trim() === '' ? null : s)

  server.registerTool('list_inbox_items', {
    description:
      'Emails the inbox sweep posted to Life HQ, newest first. Default: open items still waiting on Ivan.',
    inputSchema: z.object({ status: z.enum(['open', 'done', 'dismissed', 'all']).default('open') }),
    annotations: READ,
  }, async ({ status }) => {
    let q = supabase.from('inbox_items').select(`id, ${INBOX_FIELDS}, created_at`)
    if (status !== 'all') q = q.eq('status', status)
    return ok(must(await q.order('received_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false }).limit(100)))
  })

  server.registerTool('save_inbox_items', {
    description:
      "Post important emails to Ivan's Today screen. Upserts by gmail_thread_id, so re-saving a thread updates it and reopens it. Drafts are only drafts: never send email.",
    inputSchema: z.object({
      items: z.array(z.object({
        gmail_thread_id: z.string().min(1).max(200),
        from_name: Text(300),
        from_email: Text(320),
        subject: Text(1000),
        received_at: z.string()
          .refine((s) => s === '' || !Number.isNaN(Date.parse(s)), 'received_at must be an ISO date-time')
          .nullish(),
        summary: Text(2000),
        why: Text(2000),
        priority: z.enum(['high', 'normal']).default('normal'),
        category: z.enum(['client', 'sponsor', 'racing', 'personal', 'other']).default('other'),
        draft_body: Text(20000),
        draft_url: Link,
        thread_url: Link,
        needs_decision: z.boolean().default(false),
      })).min(1).max(30),
    }),
  }, async ({ items }) => {
    const user_id = await userId()
    const now = new Date().toISOString()
    const rows = items.map((i) => ({
      user_id,
      gmail_thread_id: i.gmail_thread_id,
      from_name: blankToNull(i.from_name),
      from_email: blankToNull(i.from_email),
      subject: blankToNull(i.subject),
      received_at: blankToNull(i.received_at),
      summary: blankToNull(i.summary),
      why: blankToNull(i.why),
      priority: i.priority,
      category: i.category,
      draft_body: blankToNull(i.draft_body),
      draft_url: blankToNull(i.draft_url),
      thread_url: blankToNull(i.thread_url),
      needs_decision: i.needs_decision,
      status: 'open',
      updated_at: now,
    }))
    const saved = must(await supabase.from('inbox_items')
      .upsert(rows, { onConflict: 'user_id,gmail_thread_id' })
      .select('id, gmail_thread_id, subject, priority, status'))
    return ok({ saved: saved?.length ?? 0, items: saved })
  })

  server.registerTool('resolve_inbox_items', {
    description:
      "Mark inbox items done (for example, Ivan replied or the thread no longer needs him). Only changes items that are still open.",
    inputSchema: z.object({ gmail_thread_ids: z.array(z.string().min(1).max(200)).min(1).max(100) }),
  }, async ({ gmail_thread_ids }) => {
    const resolved = must(await supabase.from('inbox_items')
      .update({ status: 'done', updated_at: new Date().toISOString() })
      .in('gmail_thread_id', gmail_thread_ids).eq('status', 'open')
      .select('gmail_thread_id'))
    return ok({ resolved: resolved?.length ?? 0, gmail_thread_ids: (resolved ?? []).map((r) => r.gmail_thread_id) })
  })

  // ───────── CRM (Waterfall Digital) ─────────
  registerCrmTools(server, supabase)

  // ───────── Content planner ─────────
  registerContentTools(server, supabase, authHeader)
}
