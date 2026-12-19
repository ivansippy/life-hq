import { addDays } from './dates'

/** How many first messages to send on one weekday, across all tracks */
export const OUTREACH_PER_DAY = 3

type Plannable = { id: string; track: 'client' | 'job' | 'sponsor'; created_at: string }

const isWeekend = (date: string) => {
  const day = new Date(date + 'T00:00').getDay()
  return day === 0 || day === 6
}

/**
 * Spreads leads that still need a first message across weekdays, starting today.
 * Tracks take turns (client, job, sponsor, client...) so each day gets a mix,
 * and within a track the oldest lead goes first. Pure logic, nothing is saved:
 * whatever isn't sent simply rolls forward the next day.
 */
export function planOutreach<T extends Plannable>(leads: T[], today: string): Map<string, string> {
  const queues = (['client', 'job', 'sponsor'] as const).map((track) =>
    leads.filter((l) => l.track === track).sort((a, b) => a.created_at.localeCompare(b.created_at)),
  )

  // Round robin through the tracks
  const order: T[] = []
  while (queues.some((q) => q.length)) {
    for (const q of queues) {
      const next = q.shift()
      if (next) order.push(next)
    }
  }

  const plan = new Map<string, string>()
  let date = today
  let usedToday = 0
  for (const lead of order) {
    while (isWeekend(date) || usedToday >= OUTREACH_PER_DAY) {
      date = addDays(date, 1)
      usedToday = 0
    }
    plan.set(lead.id, date)
    usedToday++
  }
  return plan
}
