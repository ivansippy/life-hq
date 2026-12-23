// Content planner rules. Claude writes the ideas; this file decides what is allowed.
// Pure functions: no database, no network, so every rule can be tested.
import { addDays } from './scheduler.ts'

export type Ctx = 'home' | 'training' | 'work' | 'travel' | 'race' | 'outdoors' | 'any'
export type Kind = 'reel' | 'carousel' | 'photo' | 'story'

export const CONTEXTS: Ctx[] = ['home', 'training', 'work', 'travel', 'race', 'outdoors', 'any']
export const KINDS: Kind[] = ['reel', 'carousel', 'photo', 'story']
export const HARD_LOAD = 100
export const MAX_POST_SHOTS_PER_DAY = 3
export const CLIPS_PER_DAY = 3
export const MAX_FEED_PER_WEEK = 2
export const DEFAULT_VOLUME: Partial<Record<Kind, number>> = { reel: 4, carousel: 2 }
/** How many shots Claude writes per post, by kind */
export const SHOTS_PER_KIND: Record<Kind, [number, number]> = { reel: [5, 8], carousel: [3, 5], photo: [1, 3], story: [1, 3] }

const FEED: Kind[] = ['reel', 'carousel', 'photo']

/** One day as the planner sees it */
export type PlanDay = { date: string; load: number; race: boolean; trip: boolean }

export type PlaceShot = {
  id: string
  /** null: an everyday clip for Stories */
  post_id: string | null
  context: Ctx
  shoot_from: string | null
  shoot_by: string | null
  /** For fixed shots: the day they already hold. For movable ones: ignored. */
  scheduled_for: string | null
  /** Captured or pinned: counts against the day, never moves */
  fixed: boolean
  /** Claude's suggested day, used first when the rules allow it */
  preferred?: string | null
}

type Load = { post: number; total: number; training: number }

/** Can a shot with this context go on this day, given what the day already holds? */
export function allowed(day: PlanDay, ctx: Ctx, load: Load, isPost: boolean): boolean {
  if (ctx === 'travel' && !day.trip) return false
  if ((ctx === 'home' || ctx === 'work') && day.trip) return false
  if (ctx === 'race' && !day.race) return false
  if (isPost && load.post >= MAX_POST_SHOTS_PER_DAY) return false

  if (day.race) {
    // One shot, before or after the race, never during
    return load.total < 1 && ['race', 'training', 'travel', 'any'].includes(ctx)
  }
  if (day.load >= HARD_LOAD) {
    // Hard day: only shots that don't touch the ride, or one training shot before or after it
    if (ctx === 'training') return load.training < 1
    return ctx === 'home' || ctx === 'work' || ctx === 'any'
  }
  return true
}

/**
 * Put shots on days. Fixed shots keep their day and use up room first. Post shots go next,
 * tightest deadline first, then everyday clips. Each movable shot takes its preferred day if
 * the rules allow it, otherwise the earliest allowed day in its window. A shot no day allows
 * gets null: the caller marks its post at risk. No rule is ever broken to make a shot fit.
 */
export function placeShots(shots: PlaceShot[], days: PlanDay[], today: string): Map<string, string | null> {
  const loads = new Map<string, Load>(days.map((d) => [d.date, { post: 0, total: 0, training: 0 }]))
  const add = (date: string, s: PlaceShot) => {
    const l = loads.get(date)
    if (!l) return
    l.total++
    if (s.post_id) l.post++
    if (s.context === 'training') l.training++
  }

  const out = new Map<string, string | null>()
  for (const s of shots.filter((s) => s.fixed)) {
    if (s.scheduled_for) add(s.scheduled_for, s)
    out.set(s.id, s.scheduled_for)
  }

  const movable = shots
    .filter((s) => !s.fixed)
    .sort((a, b) =>
      Number(a.post_id === null) - Number(b.post_id === null) ||
      (a.shoot_by ?? '9999-12-31').localeCompare(b.shoot_by ?? '9999-12-31')
    )

  for (const s of movable) {
    const from = s.shoot_from && s.shoot_from > today ? s.shoot_from : today
    const window = days.filter((d) => d.date >= from && (!s.shoot_by || d.date <= s.shoot_by))
    const fits = (d: PlanDay) => allowed(d, s.context, loads.get(d.date)!, s.post_id !== null)
    const pick = window.find((d) => d.date === s.preferred && fits(d)) ?? window.find(fits)
    if (pick) add(pick.date, s)
    out.set(s.id, pick?.date ?? null)
  }
  return out
}

// ───────── Monthly draft ─────────

export type DraftPost = {
  title: string
  kind: Kind
  format: string | null
  hook: string | null
  concept: string | null
  ending: string | null
  caption: string | null
  film_by: string
  post_on: string
  sponsor_id: string | null
  deliverable_id: string | null
}

export type OpenDeliverable = { id: string; sponsor_id: string; sponsor_name: string; type: string; due_date: string }

/** Monday of the week a date falls in (weeks run Monday to Sunday) */
export function weekOf(date: string) {
  const dow = (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7
  return addDays(date, -dow)
}

const kindForDeliverable = (type: string): Kind => (type === 'video' ? 'reel' : type === 'story' ? 'story' : 'photo')

/**
 * Turn Claude's draft into posts that follow the rules:
 * dates inside the month with filming before posting, real sponsors and deliverables only,
 * a post for every open deliverable, no more than 2 feed posts a week and the default volume
 * for unsponsored posts. Notes explain anything that was changed or couldn't be met.
 */
export function shapeMonth(
  drafts: Partial<DraftPost>[],
  deliverables: OpenDeliverable[],
  opts: { monthStart: string; monthEnd: string; today: string; sponsorIds: Set<string> },
): { posts: DraftPost[]; notes: string[] } {
  const notes: string[] = []
  const open = new Map(deliverables.map((d) => [d.id, d]))
  const used = new Set<string>()
  const tomorrow = addDays(opts.today, 1)
  const inMonth = (d: unknown): d is string =>
    typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= opts.monthStart && d < opts.monthEnd

  const shaped: DraftPost[] = []
  for (const d of drafts) {
    if (!d.title || !d.kind || !KINDS.includes(d.kind)) continue
    if (!inMonth(d.post_on)) {
      notes.push(`Dropped "${d.title}": post date outside the month.`)
      continue
    }
    const p: DraftPost = {
      title: d.title.trim(),
      kind: d.kind,
      format: d.format ?? null,
      hook: d.hook ?? null,
      concept: d.concept ?? null,
      ending: d.ending ?? null,
      caption: d.caption ?? null,
      post_on: d.post_on,
      film_by: d.film_by ?? '',
      sponsor_id: d.sponsor_id && opts.sponsorIds.has(d.sponsor_id) ? d.sponsor_id : null,
      deliverable_id: null,
    }

    const del = d.deliverable_id ? open.get(d.deliverable_id) : undefined
    if (del && !used.has(del.id)) {
      used.add(del.id)
      p.deliverable_id = del.id
      p.sponsor_id = del.sponsor_id
      if (p.post_on > del.due_date) p.post_on = del.due_date
    }

    // Film at least the day before posting, and never in the past
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.film_by) || p.film_by >= p.post_on) p.film_by = addDays(p.post_on, -2)
    if (p.film_by < tomorrow) p.film_by = tomorrow
    if (p.film_by >= p.post_on) {
      notes.push(`Dropped "${p.title}": no time to film before ${p.post_on}.`)
      if (p.deliverable_id) used.delete(p.deliverable_id)
      continue
    }
    shaped.push(p)
  }

  // Every open deliverable gets a post
  for (const del of deliverables.filter((x) => !used.has(x.id))) {
    const post_on = del.due_date < opts.monthEnd ? del.due_date : addDays(opts.monthEnd, -1)
    const film_by = addDays(post_on, -2) < tomorrow ? tomorrow : addDays(post_on, -2)
    if (film_by >= post_on) {
      notes.push(`${del.sponsor_name} ${del.type} due ${del.due_date} has no time left to film.`)
      continue
    }
    shaped.push({
      title: `${del.sponsor_name} ${del.type}`, kind: kindForDeliverable(del.type), format: null, hook: null,
      concept: 'Placeholder for a sponsor deliverable: fill in the idea at the audit.', ending: null, caption: null,
      film_by, post_on, sponsor_id: del.sponsor_id, deliverable_id: del.id,
    })
    notes.push(`Added a placeholder post for ${del.sponsor_name} ${del.type} due ${del.due_date}.`)
  }

  // Volume: sponsor deliverables always stay; other posts must fit the weekly and monthly caps
  shaped.sort((a, b) => a.post_on.localeCompare(b.post_on) || Number(!a.deliverable_id) - Number(!b.deliverable_id))
  const perWeek = new Map<string, number>()
  const perKind = new Map<Kind, number>()
  for (const p of shaped.filter((p) => p.deliverable_id)) {
    if (FEED.includes(p.kind)) perWeek.set(weekOf(p.post_on), (perWeek.get(weekOf(p.post_on)) ?? 0) + 1)
    perKind.set(p.kind, (perKind.get(p.kind) ?? 0) + 1)
  }
  for (const [week, n] of perWeek) {
    if (n > MAX_FEED_PER_WEEK) notes.push(`Week of ${week} has ${n} sponsor feed posts, over the limit of ${MAX_FEED_PER_WEEK}.`)
  }

  const posts: DraftPost[] = []
  for (const p of shaped) {
    if (p.deliverable_id) {
      posts.push(p)
      continue
    }
    const week = weekOf(p.post_on)
    const cap = DEFAULT_VOLUME[p.kind]
    if (FEED.includes(p.kind) && (perWeek.get(week) ?? 0) >= MAX_FEED_PER_WEEK) {
      notes.push(`Dropped "${p.title}": week of ${week} already has ${MAX_FEED_PER_WEEK} feed posts.`)
      continue
    }
    if (cap !== undefined && (perKind.get(p.kind) ?? 0) >= cap) {
      notes.push(`Dropped "${p.title}": already ${cap} ${p.kind}s this month.`)
      continue
    }
    if (FEED.includes(p.kind)) perWeek.set(week, (perWeek.get(week) ?? 0) + 1)
    perKind.set(p.kind, (perKind.get(p.kind) ?? 0) + 1)
    posts.push(p)
  }
  posts.sort((a, b) => a.post_on.localeCompare(b.post_on))

  const feed = posts.filter((p) => FEED.includes(p.kind))
  const sponsored = feed.filter((p) => p.sponsor_id).length
  if (feed.length && sponsored * 2 > feed.length) {
    notes.push(`${sponsored} of ${feed.length} feed posts are sponsored, more than half. The deliverables due this month need it.`)
  }
  return { posts, notes }
}

// ───────── Claude's shots ─────────

export type ShotIdea = { description: string; tip: string | null; context: Ctx; preferred_day: string | null }

/** Keep shot ideas that are usable, up to the kind's maximum */
export function cleanShots(ideas: Partial<ShotIdea>[], max: number): ShotIdea[] {
  return ideas
    .filter((s) => typeof s.description === 'string' && s.description.trim().length >= 3)
    .slice(0, max)
    .map((s) => ({
      description: s.description!.trim().slice(0, 300),
      tip: s.tip?.trim() ? s.tip.trim().slice(0, 200) : null,
      context: CONTEXTS.includes(s.context as Ctx) ? (s.context as Ctx) : 'any',
      preferred_day: typeof s.preferred_day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.preferred_day) ? s.preferred_day : null,
    }))
}
