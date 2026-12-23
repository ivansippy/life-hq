// Content planner tools: monthly plans, posts, shots, sponsor content briefs, and the monthly review.
// Same rules as tools.ts: the client is scoped to Ivan's login (RLS) and there are no delete tools.
// Nothing here publishes anything: Life HQ plans and reminds, Ivan films, edits and posts.
// Edit and post tasks are made and kept in step by database triggers, so saving a post here
// behaves exactly like the app.
import type { McpServer } from '@modelcontextprotocol/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
const MonthStr = z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM')
const denverToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Denver' })
const ok = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })
const READ = { readOnlyHint: true }

const monthBounds = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return { start: `${ym}-01`, end: new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10) }
}

const PostStatus = z.enum(['idea', 'planned', 'filmed', 'edited', 'posted', 'skipped'])
const PostKind = z.enum(['reel', 'carousel', 'photo', 'story'])
const ShotContext = z.enum(['home', 'training', 'work', 'travel', 'race', 'outdoors', 'any'])
const Count = z.number().int().min(0)

const ShotInput = z.object({
  description: z.string().min(3).max(300).describe('One clear action to film alone with a phone in under 30 seconds'),
  tip: z.string().max(200).optional(),
  context: ShotContext.default('any'),
  shoot_from: DateStr.optional(),
  shoot_by: DateStr.optional().describe("Defaults to the post's film_by"),
  scheduled_for: DateStr.optional(),
  pinned: z.boolean().default(false).describe('Ivan chose this day: the planner will not move it'),
})

const PostFields = {
  title: z.string().min(2).max(200),
  kind: PostKind,
  format: z.string().max(100).optional().describe("One of the plan's formats (repeatable series)"),
  hook: z.string().max(500).optional(),
  concept: z.string().max(2000).optional(),
  ending: z.string().max(500).optional(),
  caption: z.string().max(2200).optional(),
  film_by: DateStr.optional().describe('Last day to film; must be before post_on'),
  post_on: DateStr.optional(),
  hold_reason: z.string().max(300).nullable().optional().describe('Set to put the post on hold, null to lift it'),
}

// Rows from untyped Supabase queries. Generated database types (backlog) will replace this.
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any

const POST_COLS =
  'id, title, kind, format, status, hook, concept, ending, caption, film_by, post_on, hold_reason, at_risk, ' +
  'posted_on, url, views, likes, comments, shares, saves, avg_watch_seconds, plan_id, sponsor_id, deliverable_id, ' +
  'sponsors ( name )'
const SHOT_COLS = 'id, post_id, description, tip, context, shoot_from, shoot_by, scheduled_for, sort, pinned, status, captured_at'
const METRICS = ['views', 'likes', 'comments', 'shares', 'saves', 'avg_watch_seconds'] as const

/** Average of the values that are filled in. Missing is never zero. */
const avg = (rows: Row[], pick: (r: Row) => number | null) => {
  const vals = rows.map(pick).filter((v): v is number => v !== null && Number.isFinite(v))
  return vals.length ? { avg: Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 1000) / 1000, n: vals.length } : null
}
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const sharesPerView = (r: Row) => (num(r.shares) !== null && num(r.views) ? num(r.shares)! / num(r.views)! : null)

const stats = (rows: Row[]) => ({
  posts: rows.length,
  ...Object.fromEntries(METRICS.map((m) => [m, avg(rows, (r) => num(r[m]))])),
  shares_per_view: avg(rows, sharesPerView),
})

export function registerContentTools(server: McpServer, supabase: SupabaseClient, authHeader: string) {
  const must = <T>(res: { data: T | null; error: { message: string } | null }): T => {
    if (res.error) throw new Error(res.error.message)
    return res.data as T
  }

  // Runs the content-plan function as Ivan, passing Claude's login token through
  const runPlanner = async (mode: 'week' | 'month') => {
    const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/content-plan`, {
      method: 'POST',
      headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, today: denverToday() }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body.error ?? `content-plan returned ${res.status}`)
    return body
  }

  const planFor = async (ym: string) =>
    must(await supabase.from('content_plans').select('*').eq('month', `${ym}-01`).maybeSingle()) as Row | null

  // Find a sponsor by id or (case-insensitive) name; errors list close matches instead of guessing
  const findSponsor = async (a: { sponsor_id?: string; sponsor_name?: string }) => {
    if (a.sponsor_id) {
      const s = must(await supabase.from('sponsors').select('id, name').eq('id', a.sponsor_id).maybeSingle())
      if (!s) throw new Error('No sponsor with that id')
      return s as { id: string; name: string }
    }
    if (!a.sponsor_name) throw new Error('Give sponsor_id or sponsor_name')
    const like = must(await supabase.from('sponsors').select('id, name').ilike('name', `%${a.sponsor_name}%`).limit(5))
    const exact = like.filter((s: Row) => s.name.toLowerCase() === a.sponsor_name!.toLowerCase())
    if (exact.length === 1) return exact[0] as { id: string; name: string }
    if (like.length === 1) return like[0] as { id: string; name: string }
    throw new Error(
      like.length === 0
        ? `No sponsor named "${a.sponsor_name}". Use list_sponsors or add_sponsor.`
        : `Several sponsors match "${a.sponsor_name}": ${like.map((s: Row) => s.name).join(', ')}. Use sponsor_id.`,
    )
  }

  /** Posts for a month: the plan's posts plus any post dated that month */
  const monthPosts = async (ym: string, planId: string | null, cols = POST_COLS) => {
    const { start, end } = monthBounds(ym)
    const inMonth = `and(post_on.gte.${start},post_on.lt.${end})`
    const rows = must(await supabase.from('posts').select(cols)
      .or(planId ? `plan_id.eq.${planId},${inMonth}` : inMonth)
      .order('post_on', { nullsFirst: false })) as Row[]
    return rows
  }

  // ───────── Plans ─────────

  server.registerTool('get_content_plan', {
    description:
      "A month's content plan (direction, formats, rules, status, review), its posts with their shots and progress, " +
      "and each sponsor's content brief with deliverables due that month. Read this before an audit or before drafting posts.",
    inputSchema: z.object({ month: MonthStr.optional().describe('YYYY-MM, default the current month (Denver)') }),
    annotations: READ,
  }, async ({ month }) => {
    const ym = month ?? denverToday().slice(0, 7)
    const { start, end } = monthBounds(ym)
    const plan = await planFor(ym)
    const posts = await monthPosts(ym, plan?.id ?? null)
    const ids = posts.map((p) => p.id)
    const [shots, sponsors] = await Promise.all([
      ids.length ? supabase.from('shots').select(SHOT_COLS).in('post_id', ids).order('sort') : { data: [], error: null },
      supabase.from('sponsors').select('id, name, content_brief, contract_end, deliverables ( id, type, due_date, status, notes )').order('name'),
    ])
    const byPost = new Map<string, Row[]>()
    for (const s of must(shots) as Row[]) byPost.set(s.post_id, [...(byPost.get(s.post_id) ?? []), s])
    const linked = new Set(posts.map((p) => p.deliverable_id).filter(Boolean))

    return ok({
      month: ym,
      plan,
      posts: posts.map((p) => {
        const list = byPost.get(p.id) ?? []
        return {
          ...p,
          shots_captured: `${list.filter((s) => s.status === 'captured').length}/${list.filter((s) => s.status !== 'skipped').length}`,
          shots: list,
        }
      }),
      sponsors: (must(sponsors) as Row[]).map((s) => ({
        id: s.id,
        name: s.name,
        contract_end: s.contract_end,
        content_brief: s.content_brief,
        deliverables_due_this_month: (s.deliverables as Row[])
          .filter((d) => d.status !== 'done' && d.due_date >= start && d.due_date < end)
          .map((d) => ({ ...d, has_post: linked.has(d.id) })),
      })),
    })
  })

  server.registerTool('save_content_plan', {
    description:
      "Create or update a month's content plan. New plans start as draft. Only set status 'approved' when Ivan clearly " +
      "says to approve the month in this conversation; never on your own judgment. Approving moves the plan's idea posts " +
      "that have film_by and post_on to planned, which creates their edit and post tasks, then plans the shots for the " +
      "next 14 days. Use 'archived' for an old month.",
    inputSchema: z.object({
      month: MonthStr,
      direction: z.string().max(4000).optional().describe('What this month is about and the tone'),
      formats: z.array(z.object({ name: z.string().min(1).max(100), description: z.string().max(500) })).max(20).optional(),
      rules: z.array(z.string().min(1).max(300)).max(30).optional().describe('Standing rules the planner must follow'),
      review: z.string().max(4000).optional().describe('What we learned at the audit'),
      status: z.enum(['draft', 'approved', 'archived']).optional(),
    }),
  }, async ({ month, status, ...fields }) => {
    const existing = await planFor(month)
    const values = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
    const plan = existing
      ? must(await supabase.from('content_plans').update({ ...values, ...(status ? { status } : {}) })
        .eq('id', existing.id).select('*').single())
      : must(await supabase.from('content_plans').insert({ month: `${month}-01`, ...values, status: status ?? 'draft' })
        .select('*').single())

    let approved = null
    if (status === 'approved') {
      const ideas = must(await supabase.from('posts').select('id, title, film_by, post_on')
        .eq('plan_id', (plan as Row).id).eq('status', 'idea')) as Row[]
      const ready = ideas.filter((p) => p.film_by && p.post_on)
      if (ready.length) {
        must(await supabase.from('posts').update({ status: 'planned' }).in('id', ready.map((p) => p.id)).select('id'))
      }
      let shots: unknown
      try {
        shots = await runPlanner('week')
      } catch (e) {
        shots = { error: `Approved, but planning shots failed: ${(e as Error).message}. Run plan_content with mode week.` }
      }
      approved = {
        moved_to_planned: ready.map((p) => p.title),
        left_as_idea_need_dates: ideas.filter((p) => !(p.film_by && p.post_on)).map((p) => ({ id: p.id, title: p.title })),
        shots,
      }
    }
    return ok({ plan, created: !existing, approved })
  })

  server.registerTool('plan_content', {
    description:
      "Run the content planner now. week: writes shots for approved posts filming in the next 14 days plus everyday " +
      "clips, and puts them on days that fit training, races and trips (captured, skipped and pinned shots are never " +
      "touched). month: drafts next month's plan and idea posts if that month has no plan yet. Both are safe to run twice.",
    inputSchema: z.object({ mode: z.enum(['week', 'month']) }),
  }, async ({ mode }) => ok(await runPlanner(mode)))

  // ───────── Posts ─────────

  server.registerTool('save_posts', {
    description:
      "Create or update up to 20 posts. Give id to update. New posts default to status idea and attach to the month's " +
      "plan (month, or the plan of their post_on). Each post can include shots to film and a sponsor deliverable: " +
      "deliverable_id links an existing one (post, story or video; post_on must be on or before its due date), " +
      "new_deliverable creates one. Never invent sponsors, places, events or people.",
    inputSchema: z.object({
      month: MonthStr.optional().describe('Plan to attach new posts to'),
      posts: z.array(z.object({
        id: z.string().uuid().optional(),
        ...PostFields,
        title: PostFields.title.optional(),
        kind: PostKind.optional(),
        status: PostStatus.optional(),
        sponsor_id: z.string().uuid().optional(),
        sponsor_name: z.string().optional(),
        deliverable_id: z.string().uuid().nullable().optional(),
        new_deliverable: z.object({
          type: z.enum(['post', 'story', 'video']),
          due_date: DateStr,
          notes: z.string().max(1000).optional(),
        }).optional().describe("Creates a deliverable for this post's sponsor (sponsor_id or sponsor_name required)"),
        shots: z.array(ShotInput).max(12).optional().describe('Added to the post; existing shots are kept'),
      })).min(1).max(20),
    }),
  }, async ({ month, posts }) => {
    const planCache = new Map<string, Row | null>()
    const planId = async (ym: string | undefined) => {
      if (!ym) return null
      if (!planCache.has(ym)) planCache.set(ym, await planFor(ym))
      return planCache.get(ym)?.id ?? null
    }

    const results = []
    for (const [i, p] of posts.entries()) {
      try {
        const { id, shots, sponsor_name, new_deliverable, ...fields } = p
        const values: Row = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))

        if (sponsor_name || (new_deliverable && values.sponsor_id)) {
          values.sponsor_id = (await findSponsor({ sponsor_id: values.sponsor_id, sponsor_name })).id
        }
        if (new_deliverable) {
          if (!values.sponsor_id) throw new Error('new_deliverable needs sponsor_id or sponsor_name')
          const d = must(await supabase.from('deliverables')
            .insert({ sponsor_id: values.sponsor_id, ...new_deliverable }).select('id').single()) as Row
          values.deliverable_id = d.id
        }

        let post: Row
        if (id) {
          if (Object.keys(values).length) {
            post = must(await supabase.from('posts').update(values).eq('id', id).select('id, title, film_by, status').single())
          } else {
            post = must(await supabase.from('posts').select('id, title, film_by, status').eq('id', id).single())
          }
        } else {
          if (!values.title || !values.kind) throw new Error('New posts need title and kind')
          values.plan_id = await planId(month ?? values.post_on?.slice(0, 7))
          post = must(await supabase.from('posts').insert({ status: 'idea', ...values })
            .select('id, title, film_by, status').single())
        }

        let shotCount = 0
        if (shots?.length) {
          const { count } = await supabase.from('shots').select('id', { count: 'exact', head: true }).eq('post_id', post.id)
          must(await supabase.from('shots').insert(shots.map((s, n) => ({
            ...s,
            post_id: post.id,
            shoot_by: s.shoot_by ?? post.film_by ?? undefined,
            sort: (count ?? 0) + n,
          }))).select('id'))
          shotCount = shots.length
        }
        results.push({ index: i, id: post.id, title: post.title, status: post.status, shots_added: shotCount })
      } catch (e) {
        results.push({ index: i, title: p.title ?? p.id, error: (e as Error).message })
      }
    }
    return ok({ saved: results.filter((r) => !('error' in r)).length, results })
  })

  server.registerTool('update_post', {
    description:
      "Update one post: dates, status, hold, caption, url, or its numbers after posting. Marking it posted completes " +
      "its tasks (and its sponsor deliverable). Setting hold_reason or skipped removes its open tasks. Enter numbers only " +
      "as Ivan gives them; leave unknown ones out (never use 0 for unknown).",
    inputSchema: z.object({
      id: z.string().uuid(),
      ...Object.fromEntries(Object.entries(PostFields).map(([k, v]) => [k, v.optional()])),
      status: PostStatus.optional(),
      posted_on: DateStr.optional(),
      url: z.string().url().max(500).optional(),
      deliverable_id: z.string().uuid().nullable().optional(),
      views: Count.optional(), likes: Count.optional(), comments: Count.optional(),
      shares: Count.optional(), saves: Count.optional(),
      avg_watch_seconds: z.number().min(0).max(3600).optional(),
    }),
  }, async ({ id, ...fields }) => {
    const values = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
    if (!Object.keys(values).length) throw new Error('Nothing to update')
    return ok(must(await supabase.from('posts').update(values).eq('id', id).select(POST_COLS).single()))
  })

  // ───────── Shots ─────────

  server.registerTool('list_shots', {
    description: 'Shots to film between two dates (default today to 7 days out), with their post. Post id null means an everyday clip for Stories.',
    inputSchema: z.object({
      from: DateStr.optional(),
      to: DateStr.optional(),
      status: z.enum(['todo', 'captured', 'skipped', 'all']).default('all'),
      post_id: z.string().uuid().optional(),
    }),
    annotations: READ,
  }, async ({ from, to, status, post_id }) => {
    const start = from ?? denverToday()
    const end = to ?? new Date(Date.parse(start + 'T00:00:00Z') + 7 * 864e5).toISOString().slice(0, 10)
    let q = supabase.from('shots').select(`${SHOT_COLS}, posts ( title, kind, post_on, status, hold_reason )`)
    q = post_id ? q.eq('post_id', post_id) : q.gte('scheduled_for', start).lte('scheduled_for', end)
    if (status !== 'all') q = q.eq('status', status)
    return ok(must(await q.order('scheduled_for').order('sort')))
  })

  server.registerTool('update_shot', {
    description:
      "Mark a shot captured or skipped, move it to another day, pin it, or reword it. Moving it pins it unless pinned " +
      "is false, so the planner keeps Ivan's choice. The day must be on or before the shot's shoot_by.",
    inputSchema: z.object({
      id: z.string().uuid(),
      status: z.enum(['todo', 'captured', 'skipped']).optional(),
      scheduled_for: DateStr.optional(),
      pinned: z.boolean().optional(),
      description: z.string().min(3).max(300).optional(),
      tip: z.string().max(200).nullable().optional(),
      context: ShotContext.optional(),
    }),
  }, async ({ id, ...fields }) => {
    const values: Row = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
    if (values.scheduled_for && values.pinned === undefined) values.pinned = true
    if (!Object.keys(values).length) throw new Error('Nothing to update')
    return ok(must(await supabase.from('shots').update(values).eq('id', id).select(SHOT_COLS).single()))
  })

  // ───────── Review ─────────

  server.registerTool('get_content_review', {
    description:
      "A month's results for the audit: every post with its numbers, averages by format and by kind (blanks are left " +
      "out, never counted as zero; n says how many posts each average uses), shares per view, planned versus posted, " +
      "and sponsor deliverables due that month met, missed or still open.",
    inputSchema: z.object({ month: MonthStr.optional().describe('YYYY-MM, default last month') }),
    annotations: READ,
  }, async ({ month }) => {
    const today = denverToday()
    const ym = month ?? (() => {
      const [y, m] = today.slice(0, 7).split('-').map(Number)
      return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)
    })()
    const { start, end } = monthBounds(ym)
    const plan = await planFor(ym)
    const posts = await monthPosts(ym, plan?.id ?? null)
    const deliverables = must(await supabase.from('deliverables')
      .select('id, type, due_date, status, sponsors ( name )').gte('due_date', start).lt('due_date', end)) as Row[]

    const group = (key: string) => {
      const groups = new Map<string, Row[]>()
      for (const p of posts.filter((p) => p.status === 'posted')) {
        const k = p[key] ?? '(none)'
        groups.set(k, [...(groups.get(k) ?? []), p])
      }
      return Object.fromEntries([...groups].map(([k, rows]) => [k, stats(rows)]))
    }
    const counted = posts.filter((p) => p.status !== 'idea')
    const linked = new Map(posts.filter((p) => p.deliverable_id).map((p) => [p.deliverable_id, p]))

    return ok({
      month: ym,
      plan: plan ? { status: plan.status, direction: plan.direction, review: plan.review } : null,
      planned_vs_posted: {
        planned: counted.length,
        posted: posts.filter((p) => p.status === 'posted').length,
        skipped: posts.filter((p) => p.status === 'skipped').length,
        not_posted: counted.filter((p) => !['posted', 'skipped'].includes(p.status)).length,
        on_hold: posts.filter((p) => p.hold_reason).length,
        still_ideas: posts.filter((p) => p.status === 'idea').length,
      },
      overall: stats(posts.filter((p) => p.status === 'posted')),
      by_format: group('format'),
      by_kind: group('kind'),
      sponsor_deliverables: deliverables.map((d) => ({
        sponsor: d.sponsors?.name,
        type: d.type,
        due_date: d.due_date,
        result: d.status === 'done' ? 'met' : d.due_date < today ? 'missed' : 'open',
        post: linked.get(d.id) ? { title: linked.get(d.id).title, status: linked.get(d.id).status } : null,
      })),
      posts: posts.map((p) => ({
        id: p.id, title: p.title, kind: p.kind, format: p.format, status: p.status, sponsor: p.sponsors?.name ?? null,
        post_on: p.post_on, posted_on: p.posted_on, url: p.url,
        ...Object.fromEntries(METRICS.map((m) => [m, num(p[m])])),
        shares_per_view: sharesPerView(p),
      })),
    })
  })

  // ───────── Sponsors ─────────

  const SponsorFields = {
    support_type: z.enum(['cash', 'product', 'both']),
    cash_value: z.number().min(0).optional(),
    product_value: z.number().min(0).optional(),
    contract_end: DateStr.optional(),
    content_brief: z.string().max(6000).optional().describe(
      'What the sponsor wants in content: required tags and mentions, products to feature, dos and donts, approval ' +
      'steps, posting windows. Summarize from contracts and emails Ivan points you to; cite which document each point came from.',
    ),
  }

  server.registerTool('add_sponsor', {
    description: 'Add a sponsor. Only from what Ivan says or a contract or email he points you to. Check list_sponsors first so there is no duplicate.',
    inputSchema: z.object({ name: z.string().min(1).max(200), ...SponsorFields }),
  }, async (a) =>
    ok(must(await supabase.from('sponsors').insert(a).select('id, name, support_type, contract_end, content_brief').single())))

  server.registerTool('update_sponsor', {
    description:
      "Update a sponsor's details or its content brief. To build the brief, read the sponsor's contract and emails Ivan " +
      'points you to, then save the content rules in plain language. This replaces the whole brief, so include what should stay.',
    inputSchema: z.object({
      sponsor_id: z.string().uuid().optional(),
      sponsor_name: z.string().optional(),
      ...Object.fromEntries(Object.entries(SponsorFields).map(([k, v]) => [k, v.optional()])),
    }),
  }, async ({ sponsor_id, sponsor_name, ...fields }) => {
    const s = await findSponsor({ sponsor_id, sponsor_name })
    const values = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
    if (!Object.keys(values).length) throw new Error('Nothing to update')
    return ok(must(await supabase.from('sponsors').update(values).eq('id', s.id)
      .select('id, name, support_type, contract_end, content_brief').single()))
  })
}
