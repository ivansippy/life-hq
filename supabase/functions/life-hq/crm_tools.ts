// CRM tools for Waterfall Digital: clients, activity, deals, retainers, invoices.
// Same rules as tools.ts: the client is scoped to Ivan's login (RLS), no delete tools,
// and nothing here emails anyone. Invoice money logic lives in database triggers,
// so marking an invoice paid here creates the income entry exactly like the app does.
import type { McpServer } from '@modelcontextprotocol/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { addDays } from '../_shared/scheduler.ts'

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
const denverToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Denver' })
const ok = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })
const READ = { readOnlyHint: true }

const OPEN = ['snapshot_sent', 'call', 'proposal']
const Stage = z.enum(['snapshot_sent', 'call', 'proposal', 'won', 'lost'])
const NET_DAYS = 14

const monthBounds = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return { start: `${ym}-01`, end: new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10) }
}
const sum = (rows: { [k: string]: unknown }[], key: string) => rows.reduce((t, r) => t + Number(r[key] ?? 0), 0)
const round = (n: number) => Math.round(n * 100) / 100

// Rows from untyped Supabase queries. Generated database types (backlog) will replace this.
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any

export function registerCrmTools(server: McpServer, supabase: SupabaseClient) {
  const must = <T>(res: { data: T | null; error: { message: string } | null }): T => {
    if (res.error) throw new Error(res.error.message)
    return res.data as T
  }

  const serviceNames = async () => {
    const rows = must(await supabase.from('services').select('id, name, kind, price, price_is_from, follow_on_service_id'))
    return new Map<string, Row>(rows.map((s: Row) => [s.id, s]))
  }

  // Find a client by id or (case-insensitive) name; errors list close matches instead of guessing
  const findClient = async (a: { client_id?: string; client_name?: string }) => {
    if (a.client_id) {
      const c = must(await supabase.from('clients').select('id, name').eq('id', a.client_id).maybeSingle())
      if (!c) throw new Error('No client with that id')
      return c as { id: string; name: string }
    }
    if (!a.client_name) throw new Error('Give client_id or client_name')
    const exact = must(await supabase.from('clients').select('id, name').ilike('name', a.client_name))
    if (exact.length === 1) return exact[0] as { id: string; name: string }
    const like = must(await supabase.from('clients').select('id, name').ilike('name', `%${a.client_name}%`).limit(5))
    if (like.length === 1) return like[0] as { id: string; name: string }
    throw new Error(
      like.length === 0
        ? `No client named "${a.client_name}". Use list_clients.`
        : `Several clients match "${a.client_name}": ${like.map((c: Row) => c.name).join(', ')}. Use client_id.`,
    )
  }

  const findInvoice = async (a: { id?: string; number?: string }) => {
    if (!a.id && !a.number) throw new Error('Give id or number')
    let q = supabase.from('invoices').select('id, number, status, amount, client_id')
    q = a.id ? q.eq('id', a.id) : q.ilike('number', a.number!)
    const inv = must(await q.maybeSingle())
    if (!inv) throw new Error('No invoice found')
    return inv as Row
  }

  // ───────── Clients and activity ─────────

  server.registerTool('list_clients', {
    description:
      'Waterfall Digital clients with status (prospect/active/past), contact details, industry, lifetime revenue (income tagged to the client), MRR from active retainers, and unpaid invoice total.',
    inputSchema: z.object({
      status: z.enum(['prospect', 'active', 'past', 'all']).default('all'),
      query: z.string().max(200).optional().describe('Matches name, contact name, email or industry'),
    }),
    annotations: READ,
  }, async (a) => {
    let q = supabase.from('clients').select('id, name, status, contact_name, email, phone, industry, source_lead_id').order('name')
    if (a.status !== 'all') q = q.eq('status', a.status)
    const [clients, inc, ret, inv] = await Promise.all([
      q,
      supabase.from('income').select('client_id, amount').not('client_id', 'is', null),
      supabase.from('retainers').select('client_id, monthly_amount').eq('status', 'active'),
      supabase.from('invoices').select('client_id, amount').in('status', ['sent', 'overdue']),
    ])
    const by = (rows: Row[] | null, key: string) => {
      const m = new Map<string, number>()
      for (const r of rows ?? []) m.set(r.client_id, (m.get(r.client_id) ?? 0) + Number(r[key]))
      return m
    }
    const revenue = by(must(inc), 'amount')
    const mrr = by(must(ret), 'monthly_amount')
    const owed = by(must(inv), 'amount')
    const needle = a.query?.toLowerCase()
    return ok(must(clients)
      .filter((c: Row) => !needle || [c.name, c.contact_name, c.email, c.industry].some((v) => v?.toLowerCase().includes(needle)))
      .map((c: Row) => ({
        ...c,
        lifetime_revenue: round(revenue.get(c.id) ?? 0),
        mrr: round(mrr.get(c.id) ?? 0),
        unpaid_invoices: round(owed.get(c.id) ?? 0),
      })))
  })

  server.registerTool('get_client', {
    description:
      'Everything about one client: details, notes, projects, deals, retainers, invoices, lifetime revenue, the outreach lead it came from, and the activity timeline (its own entries plus the source lead\'s).',
    inputSchema: z.object({ client_id: z.uuid().optional(), client_name: z.string().max(200).optional() }),
    annotations: READ,
  }, async (a) => {
    const { id } = await findClient(a)
    const client = must(await supabase.from('clients')
      .select('id, name, status, contact_name, email, phone, industry, notes, source_lead_id, created_at').eq('id', id).single()) as Row
    const timeline = client.source_lead_id
      ? supabase.from('interactions').select('type, date, summary, lead_id').or(`client_id.eq.${id},lead_id.eq.${client.source_lead_id}`)
      : supabase.from('interactions').select('type, date, summary, lead_id').eq('client_id', id)
    const [services, projects, deals, retainers, invoices, income, interactions, lead] = await Promise.all([
      serviceNames(),
      supabase.from('projects').select('id, name, status, deadline, quoted_amount, service_id').eq('client_id', id),
      supabase.from('deals').select('id, stage, value, service_id, expected_close, closed_on, notes').eq('client_id', id),
      supabase.from('retainers').select('id, service_id, monthly_amount, status, start_date, next_bill_date').eq('client_id', id),
      supabase.from('invoices').select('id, number, amount, status, issued_on, due_date, paid_on, memo').eq('client_id', id).order('issued_on', { ascending: false }),
      supabase.from('income').select('amount').eq('client_id', id),
      timeline.order('date', { ascending: false }).limit(50),
      client.source_lead_id
        ? supabase.from('leads').select('name, why, url, status, created_at').eq('id', client.source_lead_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ])
    const svc = (r: Row) => ({ ...r, service: r.service_id ? services.get(r.service_id)?.name ?? null : null, service_id: undefined })
    return ok({
      client,
      lifetime_revenue: round(sum(must(income), 'amount')),
      projects: must(projects).map(svc),
      deals: must(deals).map(svc),
      retainers: must(retainers).map(svc),
      invoices: must(invoices),
      source_lead: must(lead),
      timeline: must(interactions).map((i: Row) => ({ ...i, while_a_lead: !!i.lead_id, lead_id: undefined })),
    })
  })

  server.registerTool('log_interaction', {
    description:
      "Add an entry to a client's or a lead's activity timeline: an email, call, meeting or note that already happened. Give exactly one of client_id or lead_id. Record what Ivan tells you; never invent details.",
    inputSchema: z.object({
      client_id: z.uuid().optional(),
      lead_id: z.uuid().optional(),
      type: z.enum(['email', 'call', 'meeting', 'note']),
      date: DateStr.optional().describe('Defaults to today (Denver)'),
      summary: z.string().min(1).max(4000),
    }),
  }, async (a) => {
    if (!!a.client_id === !!a.lead_id) throw new Error('Give exactly one of client_id or lead_id')
    return ok(must(await supabase.from('interactions').insert({
      client_id: a.client_id ?? null, lead_id: a.lead_id ?? null,
      type: a.type, date: a.date ?? denverToday(), summary: a.summary,
    }).select('id, type, date, summary').single()))
  })

  server.registerTool('convert_lead_to_client', {
    description:
      "Turn a won client lead into a client in one step: creates the client (or links an existing client with the same name), copies the lead's contact details, keeps the lead's history linked, moves its deals to the client, and marks the lead won. Only when Ivan says the lead became a client. Safe to repeat: returns the same client.",
    inputSchema: z.object({
      lead_id: z.uuid(),
      name: z.string().max(200).optional().describe("Defaults to the lead's name"),
      contact_name: z.string().max(200).optional(),
      email: z.string().max(200).optional(),
      phone: z.string().max(50).optional(),
      industry: z.string().max(100).optional(),
    }),
  }, async (a) => {
    const clientId = must(await supabase.rpc('convert_lead_to_client', {
      p_lead_id: a.lead_id, p_name: a.name ?? null, p_contact_name: a.contact_name ?? null,
      p_email: a.email ?? null, p_phone: a.phone ?? null, p_industry: a.industry ?? null,
    }))
    return ok(must(await supabase.from('clients').select('id, name, status, contact_name, email').eq('id', clientId).single()))
  })

  // ───────── Deals and retainers ─────────

  server.registerTool('list_deals', {
    description:
      'Deals in the Waterfall Digital pipeline with who (client or lead), service, value (monthly for recurring services), stage and expected close. Stages: snapshot_sent, call, proposal, won, lost.',
    inputSchema: z.object({
      stage: z.enum(['open', 'won', 'lost', 'all', 'snapshot_sent', 'call', 'proposal']).default('open'),
      client_id: z.uuid().optional(),
    }),
    annotations: READ,
  }, async (a) => {
    let q = supabase.from('deals')
      .select('id, client_id, lead_id, service_id, project_id, value, stage, expected_close, closed_on, notes, clients ( name ), leads ( name )')
      .order('expected_close', { nullsFirst: false })
    if (a.stage === 'open') q = q.in('stage', OPEN)
    else if (a.stage !== 'all') q = q.eq('stage', a.stage)
    if (a.client_id) q = q.eq('client_id', a.client_id)
    const [rows, services] = await Promise.all([q, serviceNames()])
    return ok(must(rows).map((d: Row) => {
      const s = d.service_id ? services.get(d.service_id) : null
      return {
        id: d.id, with: d.clients?.name ?? d.leads?.name, client_id: d.client_id, lead_id: d.lead_id,
        service: s?.name ?? null, recurring: s?.kind === 'recurring', value: Number(d.value),
        stage: d.stage, expected_close: d.expected_close, closed_on: d.closed_on, notes: d.notes, project_id: d.project_id,
      }
    }))
  })

  server.registerTool('create_deal', {
    description:
      'Add a deal to the pipeline for a client or a client lead (give one). service is matched by name against the catalog; value defaults to the service price.',
    inputSchema: z.object({
      client_id: z.uuid().optional(),
      lead_id: z.uuid().optional(),
      service: z.string().max(200).optional(),
      value: z.number().min(0).optional(),
      stage: Stage.default('snapshot_sent'),
      expected_close: DateStr.optional(),
      notes: z.string().max(2000).optional(),
    }),
  }, async (a) => {
    if (!a.client_id && !a.lead_id) throw new Error('Give client_id or lead_id')
    let service: Row = null
    if (a.service) {
      service = must(await supabase.from('services').select('id, name, price').ilike('name', `%${a.service}%`).limit(2))
      if (service.length !== 1) throw new Error(`Service "${a.service}" matched ${service.length} catalog entries`)
      service = service[0]
    }
    return ok(must(await supabase.from('deals').insert({
      client_id: a.client_id ?? null, lead_id: a.lead_id ?? null, service_id: service?.id ?? null,
      value: a.value ?? Number(service?.price ?? 0), stage: a.stage,
      expected_close: a.expected_close ?? null, notes: a.notes ?? null,
    }).select('id, stage, value, expected_close').single()))
  })

  server.registerTool('update_deal', {
    description:
      "Move a deal to another stage or change its value, expected close date or notes. Only mark a deal won or lost when Ivan says so. Won/lost stamps the close date; reopening clears it. Changing stage or close date closes the deal's follow up task.",
    inputSchema: z.object({
      id: z.uuid(),
      stage: Stage.optional(),
      value: z.number().min(0).optional(),
      expected_close: DateStr.nullable().optional(),
      notes: z.string().max(2000).optional(),
    }),
  }, async ({ id, ...fields }) => {
    if (Object.keys(fields).length === 0) throw new Error('Nothing to update')
    return ok(must(await supabase.from('deals').update(fields).eq('id', id)
      .select('id, stage, value, expected_close, closed_on, client_id, lead_id').single()))
  })

  server.registerTool('list_retainers', {
    description: 'Monthly retainers with client, service, monthly amount, status and next bill date. MRR is the sum of active ones.',
    inputSchema: z.object({ status: z.enum(['active', 'paused', 'cancelled', 'all']).default('active') }),
    annotations: READ,
  }, async (a) => {
    let q = supabase.from('retainers')
      .select('id, client_id, service_id, monthly_amount, start_date, status, next_bill_date, notes, clients ( name )')
      .order('next_bill_date')
    if (a.status !== 'all') q = q.eq('status', a.status)
    const [rows, services] = await Promise.all([q, serviceNames()])
    const list = must(rows).map((r: Row) => ({
      id: r.id, client: r.clients?.name, client_id: r.client_id,
      service: r.service_id ? services.get(r.service_id)?.name ?? null : null,
      monthly_amount: Number(r.monthly_amount), status: r.status,
      start_date: r.start_date, next_bill_date: r.next_bill_date, notes: r.notes,
    }))
    return ok({ mrr: round(list.filter((r: Row) => r.status === 'active').reduce((t: number, r: Row) => t + r.monthly_amount, 0)), retainers: list })
  })

  server.registerTool('get_pipeline_summary', {
    description:
      'The business at a glance for a month (default this month, Denver): MRR, open pipeline value by stage, deals won this month, income earned vs the monthly target, and unpaid and overdue invoices.',
    inputSchema: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM').optional() }),
    annotations: READ,
  }, async (a) => {
    const { start, end } = monthBounds(a.month ?? denverToday().slice(0, 7))
    const [ret, deals, inc, inv, settings] = await Promise.all([
      supabase.from('retainers').select('monthly_amount').eq('status', 'active'),
      supabase.from('deals').select('value, stage, closed_on'),
      supabase.from('income').select('amount').gte('received_on', start).lt('received_on', end),
      supabase.from('invoices').select('amount, status').in('status', ['draft', 'sent', 'overdue']),
      supabase.from('settings').select('monthly_target').maybeSingle(),
    ])
    const d = must(deals) as Row[]
    const open = d.filter((x) => OPEN.includes(x.stage))
    const won = d.filter((x) => x.stage === 'won' && x.closed_on >= start && x.closed_on < end)
    const invoices = must(inv) as Row[]
    const earned = sum(must(inc), 'amount')
    const target = Number(must(settings)?.monthly_target ?? 4000)
    return ok({
      month: start.slice(0, 7),
      mrr: round(sum(must(ret), 'monthly_amount')),
      open_pipeline: {
        value: round(sum(open, 'value')), deals: open.length,
        by_stage: Object.fromEntries(OPEN.map((s) => [s, round(sum(open.filter((x) => x.stage === s), 'value'))])),
      },
      won: { value: round(sum(won, 'value')), deals: won.length },
      income: { earned: round(earned), target, remaining: round(Math.max(0, target - earned)), pct: target ? Math.round((earned / target) * 100) : 0 },
      invoices: {
        drafts: round(sum(invoices.filter((i) => i.status === 'draft'), 'amount')),
        unpaid: round(sum(invoices.filter((i) => i.status !== 'draft'), 'amount')),
        overdue: round(sum(invoices.filter((i) => i.status === 'overdue'), 'amount')),
        overdue_count: invoices.filter((i) => i.status === 'overdue').length,
      },
    })
  })

  // ───────── Invoices ─────────

  server.registerTool('list_invoices', {
    description: 'Invoices across clients with number, client, amount, status (draft/sent/paid/overdue), issue, due and paid dates. Default: everything not yet paid.',
    inputSchema: z.object({
      status: z.enum(['unpaid', 'draft', 'sent', 'overdue', 'paid', 'all']).default('unpaid'),
      client_id: z.uuid().optional(),
    }),
    annotations: READ,
  }, async (a) => {
    let q = supabase.from('invoices')
      .select('id, number, client_id, amount, status, issued_on, due_date, paid_on, account, memo, clients ( name ), projects ( name )')
      .order('due_date')
    if (a.status === 'unpaid') q = q.neq('status', 'paid')
    else if (a.status !== 'all') q = q.eq('status', a.status)
    if (a.client_id) q = q.eq('client_id', a.client_id)
    return ok(must(await q).map((i: Row) => ({
      ...i, amount: Number(i.amount), client: i.clients?.name, project: i.projects?.name ?? null, clients: undefined, projects: undefined,
    })))
  })

  server.registerTool('create_invoice', {
    description:
      `Create a draft invoice for a client (numbered WD-0001 and so on automatically). Due ${NET_DAYS} days after issue unless due_date is given. It stays a draft: this never emails the client, and Ivan sends it himself.`,
    inputSchema: z.object({
      client_id: z.uuid().optional(),
      client_name: z.string().max(200).optional(),
      amount: z.number().positive(),
      memo: z.string().max(300).optional().describe("What it's for, e.g. 'Website build, 50% deposit'"),
      project_id: z.uuid().optional(),
      issued_on: DateStr.optional(),
      due_date: DateStr.optional(),
    }),
  }, async (a) => {
    const client = await findClient(a)
    const issued = a.issued_on ?? denverToday()
    return ok(must(await supabase.from('invoices').insert({
      client_id: client.id, project_id: a.project_id ?? null, amount: a.amount, memo: a.memo ?? null,
      issued_on: issued, due_date: a.due_date ?? addDays(issued, NET_DAYS),
    }).select('id, number, amount, status, issued_on, due_date, memo').single()))
  })

  server.registerTool('mark_invoice_paid', {
    description:
      "Mark an invoice paid. This logs the amount as client income automatically (Money page, monthly target, client lifetime revenue) and closes any chase task. Only when Ivan confirms the money arrived. Find the invoice by id or number (e.g. WD-0003).",
    inputSchema: z.object({
      id: z.uuid().optional(),
      number: z.string().max(20).optional(),
      paid_on: DateStr.optional().describe('Defaults to today (Denver)'),
      account: z.enum(['racing', 'personal']).optional().describe('Which bank account it went into; defaults to the invoice account (personal)'),
    }),
  }, async (a) => {
    const inv = await findInvoice(a)
    if (inv.status === 'paid') return ok({ already_paid: true, number: inv.number })
    const updated = must(await supabase.from('invoices')
      .update({ status: 'paid', paid_on: a.paid_on ?? denverToday(), ...(a.account && { account: a.account }) })
      .eq('id', inv.id).select('id, number, amount, status, paid_on, account, income_id').single())
    return ok(updated)
  })
}
