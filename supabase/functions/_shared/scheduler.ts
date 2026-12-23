export type SchedTask = {
  id: string
  est_minutes: number
  due_date: string | null
  created_at: string
  /** Earliest day the task may go on, e.g. editing can't start before the footage exists */
  not_before?: string | null
}
export type Day = { date: string; capacity: number }
export type Placement = { id: string; scheduled_for: string | null; at_risk: boolean }

/** Date math on YYYY-MM-DD strings, in UTC so the server's timezone can't shift days */
export function addDays(date: string, n: number) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function isWeekend(date: string) {
  const day = new Date(date + 'T00:00:00Z').getUTCDay()
  return day === 0 || day === 6
}

/** Earliest-deadline-first greedy placement. No database, no network: just logic. */
export function buildSchedule(tasks: SchedTask[], days: Day[]): Placement[] {
  const remaining = new Map(days.map((d) => [d.date, d.capacity]))
  const sorted = [...tasks].sort(
    (a, b) =>
      (a.due_date ?? '9999-12-31').localeCompare(b.due_date ?? '9999-12-31') ||
      a.created_at.localeCompare(b.created_at),
  )

  const lastDay = days.length ? days[days.length - 1].date : null

  return sorted.map((t) => {
    const slot = days.find((d) => {
      if (t.not_before && d.date < t.not_before) return false
      const left = remaining.get(d.date)!
      // Fits, or it's a big task and this day is still completely empty
      return left >= t.est_minutes || (left === d.capacity && left > 0)
    })
    if (!slot) {
      // Not time yet: its first allowed day is past the window, so it isn't late
      const notYet = !!t.not_before && lastDay !== null && t.not_before > lastDay
      return { id: t.id, scheduled_for: null, at_risk: t.due_date !== null && !notYet }
    }

    remaining.set(slot.date, remaining.get(slot.date)! - t.est_minutes)
    return {
      id: t.id,
      scheduled_for: slot.date,
      at_risk: t.due_date !== null && slot.date > t.due_date,
    }
  })
}
