import type { Tone } from './styles'

export type ClientStatus = 'prospect' | 'active' | 'past'

export type Client = {
  id: string
  name: string
  status: ClientStatus
  contact_name: string | null
  email: string | null
  phone: string | null
  industry: string | null
  source_lead_id: string | null
  notes: string | null
  created_at: string
}

export type InteractionType = 'email' | 'call' | 'meeting' | 'note'

export type Interaction = {
  id: string
  client_id: string | null
  lead_id: string | null
  type: InteractionType
  date: string
  summary: string
  created_at: string
}

export const CLIENT_FIELDS = 'id, name, status, contact_name, email, phone, industry, source_lead_id, notes, created_at'

export const CLIENT_STATUSES = [
  { value: 'prospect', label: 'Prospect' },
  { value: 'active', label: 'Active' },
  { value: 'past', label: 'Past' },
] as const

export const STATUS_TONE: Record<ClientStatus, Tone> = { prospect: 'blue', active: 'green', past: 'muted' }
export const STATUS_LABEL: Record<ClientStatus, string> = { prospect: 'Prospect', active: 'Active', past: 'Past' }

export const INTERACTION_TYPES = [
  { value: 'email', label: 'Email' },
  { value: 'call', label: 'Call' },
  { value: 'meeting', label: 'Meeting' },
  { value: 'note', label: 'Note' },
] as const

/** "Jane Doe, jane@acme.com" or whatever contact details exist */
export const contactLine = (c: Pick<Client, 'contact_name' | 'email' | 'phone'>) =>
  [c.contact_name, c.email ?? c.phone].filter(Boolean).join(', ')
