import { supabase } from './supabase'
import { money } from './format'
import type { Tone } from './styles'

export type ServiceKind = 'one_time' | 'recurring' | 'hourly'

export type Service = {
  id: string
  name: string
  kind: ServiceKind
  price: number
  price_is_from: boolean
  follow_on_service_id: string | null
  active: boolean
}

export type DealStage = 'snapshot_sent' | 'call' | 'proposal' | 'won' | 'lost'

export type Deal = {
  id: string
  client_id: string | null
  lead_id: string | null
  service_id: string | null
  project_id: string | null
  value: number
  stage: DealStage
  expected_close: string | null
  closed_on: string | null
  notes: string | null
  created_at: string
  clients: { name: string } | null
  leads: { name: string; track: string } | null
}

export type RetainerStatus = 'active' | 'paused' | 'cancelled'

export type Retainer = {
  id: string
  client_id: string
  service_id: string | null
  monthly_amount: number
  start_date: string
  status: RetainerStatus
  next_bill_date: string | null
  notes: string | null
  clients: { name: string } | null
}

export const DEAL_FIELDS =
  'id, client_id, lead_id, service_id, project_id, value, stage, expected_close, closed_on, notes, created_at, clients ( name ), leads ( name, track )'
export const RETAINER_FIELDS =
  'id, client_id, service_id, monthly_amount, start_date, status, next_bill_date, notes, clients ( name )'

export const OPEN_STAGES = ['snapshot_sent', 'call', 'proposal'] as const satisfies readonly DealStage[]

export const STAGES: { value: DealStage; label: string }[] = [
  { value: 'snapshot_sent', label: 'Snapshot sent' },
  { value: 'call', label: 'Call' },
  { value: 'proposal', label: 'Proposal' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
]
export const STAGE_LABEL = Object.fromEntries(STAGES.map((s) => [s.value, s.label])) as Record<DealStage, string>
export const STAGE_TONE: Record<DealStage, Tone> = {
  snapshot_sent: 'neutral',
  call: 'blue',
  proposal: 'amber',
  won: 'green',
  lost: 'muted',
}

export const RETAINER_STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'paused', label: 'Paused' },
  { value: 'cancelled', label: 'Cancelled' },
] as const

/** Next open stage, or null once at proposal */
export const nextStage = (s: DealStage): DealStage | null =>
  s === 'snapshot_sent' ? 'call' : s === 'call' ? 'proposal' : null

const UNIT: Record<ServiceKind, string> = { one_time: '', recurring: '/mo', hourly: '/hr' }
export const unit = (kind: ServiceKind | undefined) => (kind ? UNIT[kind] : '')

/** "$1,500+", "$100/mo", "$65/hr" */
export const priceLabel = (s: Pick<Service, 'price' | 'price_is_from' | 'kind'>) =>
  `${money(Number(s.price))}${s.price_is_from ? '+' : ''}${UNIT[s.kind]}`

/** Who a deal is with: the client if it has one, else the lead */
export const dealWho = (d: Pick<Deal, 'clients' | 'leads'>) => d.clients?.name ?? d.leads?.name ?? 'Unknown'

export async function loadServices(): Promise<Service[]> {
  const { data, error } = await supabase
    .from('services')
    .select('id, name, kind, price, price_is_from, follow_on_service_id, active')
    .order('sort')
  if (error) throw new Error(error.message)
  return data.map((s) => ({ ...s, price: Number(s.price) })) as Service[]
}

export async function loadMonthlyTarget(): Promise<number> {
  const { data } = await supabase.from('settings').select('monthly_target').maybeSingle()
  return Number(data?.monthly_target ?? 4000)
}

export type PipelineSummary = {
  mrr: number
  activeRetainers: number
  openValue: number
  openDeals: number
  wonThisMonth: number
  wonDeals: number
  earnedThisMonth: number
  target: number
}

/** The four dashboard numbers, all computed from fetched rows */
export async function loadPipelineSummary(start: string, end: string): Promise<PipelineSummary> {
  const [r, d, inc, target] = await Promise.all([
    supabase.from('retainers').select('monthly_amount').eq('status', 'active'),
    supabase.from('deals').select('value, stage, closed_on'),
    supabase.from('income').select('amount').gte('received_on', start).lt('received_on', end),
    loadMonthlyTarget(),
  ])
  const err = r.error ?? d.error ?? inc.error
  if (err) throw new Error(err.message)
  const retainers = r.data ?? []
  const deals = (d.data ?? []).map((x) => ({ ...x, value: Number(x.value) }))
  const open = deals.filter((x) => (OPEN_STAGES as readonly string[]).includes(x.stage))
  const won = deals.filter((x) => x.stage === 'won' && x.closed_on && x.closed_on >= start && x.closed_on < end)
  const sum = (xs: { value: number }[]) => xs.reduce((t, x) => t + x.value, 0)
  return {
    mrr: retainers.reduce((t, x) => t + Number(x.monthly_amount), 0),
    activeRetainers: retainers.length,
    openValue: sum(open),
    openDeals: open.length,
    wonThisMonth: sum(won),
    wonDeals: won.length,
    earnedThisMonth: (inc.data ?? []).reduce((t, x) => t + Number(x.amount), 0),
    target,
  }
}

export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'overdue'

export type Invoice = {
  id: string
  number: string
  client_id: string
  project_id: string | null
  retainer_id: string | null
  amount: number
  issued_on: string
  due_date: string
  status: InvoiceStatus
  sent_on: string | null
  paid_on: string | null
  account: 'racing' | 'personal'
  memo: string | null
  clients: { name: string; email: string | null } | null
  projects: { name: string } | null
}

export const INVOICE_FIELDS =
  'id, number, client_id, project_id, retainer_id, amount, issued_on, due_date, status, sent_on, paid_on, account, memo, clients ( name, email ), projects ( name )'

export const INVOICE_STATUSES: { value: InvoiceStatus; label: string }[] = [
  { value: 'overdue', label: 'Overdue' },
  { value: 'draft', label: 'Draft' },
  { value: 'sent', label: 'Sent' },
  { value: 'paid', label: 'Paid' },
]
export const INVOICE_LABEL = Object.fromEntries(INVOICE_STATUSES.map((s) => [s.value, s.label])) as Record<InvoiceStatus, string>
export const INVOICE_TONE: Record<InvoiceStatus, Tone> = { draft: 'neutral', sent: 'blue', paid: 'green', overdue: 'red' }

/** Default payment terms */
export const NET_DAYS = 14

export const toInvoice = (x: Invoice) => ({ ...x, amount: Number(x.amount) })
