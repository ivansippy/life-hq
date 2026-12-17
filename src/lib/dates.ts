import { localDate } from './format'

/** Parse YYYY-MM-DD as a LOCAL date (plain strings parse as UTC) */
const parse = (d: string) => new Date(d + 'T00:00')

export function monthRange(today: string) {
  const d = parse(today)
  return {
    start: localDate(new Date(d.getFullYear(), d.getMonth(), 1)),
    end: localDate(new Date(d.getFullYear(), d.getMonth() + 1, 1)),
    name: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
  }
}

export function addDays(date: string, n: number) {
  const d = parse(date)
  d.setDate(d.getDate() + n)
  return localDate(d)
}

/** Whole days from a to b (negative if b is before a) */
export function daysBetween(a: string, b: string) {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000)
}


export function shortDate(date: string) {
  return parse(date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

/** "Dec 17" */
export function dayMonth(date: string) {
  return parse(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** "Thursday, December 17" */
export function longDate(date: string) {
  return parse(date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
}
