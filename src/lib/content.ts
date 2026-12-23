// Content planner: types, labels and the calls shared by the Today card, the Content tab and the Calendar.
// Edit and post tasks are kept in step by database triggers, so screens only change posts and shots.
import { supabase } from './supabase'

export type ShotStatus = 'todo' | 'captured' | 'skipped'
export type PostStatus = 'idea' | 'planned' | 'filmed' | 'edited' | 'posted' | 'skipped'
export type PostKind = 'reel' | 'carousel' | 'photo' | 'story'

export type Shot = {
  id: string
  post_id: string | null
  description: string
  tip: string | null
  context: string
  shoot_by: string | null
  scheduled_for: string | null
  sort: number
  pinned: boolean
  status: ShotStatus
}

export type Post = {
  id: string
  title: string | null
  kind: PostKind | null
  format: string | null
  status: PostStatus
  hook: string | null
  concept: string | null
  ending: string | null
  caption: string | null
  film_by: string | null
  post_on: string | null
  hold_reason: string | null
  at_risk: boolean
  posted_on: string | null
  url: string | null
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
  avg_watch_seconds: number | null
  deliverable_id: string | null
  sponsors: { name: string } | null
}

export type ContentPlan = {
  id: string
  month: string
  direction: string | null
  formats: { name: string; description: string }[]
  rules: string[]
  status: 'draft' | 'approved' | 'archived'
  review: string | null
}

export const SHOT_FIELDS = 'id, post_id, description, tip, context, shoot_by, scheduled_for, sort, pinned, status'
export const POST_FIELDS =
  'id, title, kind, format, status, hook, concept, ending, caption, film_by, post_on, hold_reason, at_risk, posted_on, url, ' +
  'views, likes, comments, shares, saves, avg_watch_seconds, deliverable_id, sponsors ( name )'

export const POST_STATUSES: PostStatus[] = ['idea', 'planned', 'filmed', 'edited', 'posted', 'skipped']
export const POST_KINDS: PostKind[] = ['reel', 'carousel', 'photo', 'story']
export const METRICS = ['views', 'likes', 'comments', 'shares', 'saves'] as const

export const STATUS_TONE: Record<PostStatus, 'muted' | 'neutral' | 'blue' | 'green' | 'amber'> = {
  idea: 'muted', planned: 'neutral', filmed: 'blue', edited: 'blue', posted: 'green', skipped: 'muted',
}

export type PlannerResult = {
  mode: string
  shots_added?: number
  clips_added?: number
  shots_moved?: number
  at_risk_posts?: string[]
  posts?: number
  skipped?: boolean
  message?: string
  error?: string
}

/** Run the content-plan function as the signed-in user */
export async function runPlanner(mode: 'week' | 'month', today: string): Promise<PlannerResult> {
  const { data, error } = await supabase.functions.invoke<PlannerResult>('content-plan', { body: { mode, today } })
  if (error || !data) throw new Error(error?.message ?? 'The planner failed')
  return data
}

/** A short summary of a week run, for a message under the button */
export function weekSummary(r: PlannerResult) {
  const parts = [`${r.shots_added ?? 0} shots and ${r.clips_added ?? 0} everyday clips added`]
  if (r.shots_moved) parts.push(`${r.shots_moved} moved`)
  if (r.at_risk_posts?.length) parts.push(`at risk: ${r.at_risk_posts.join(', ')}`)
  return parts.join(', ')
}

/**
 * Approve a month: the plan becomes approved, its idea posts with both dates become planned
 * (the database then makes their edit and post tasks), and the week's shots are planned.
 * Posts without dates stay ideas and are returned so the screen can say so.
 */
export async function approvePlan(planId: string, today: string) {
  const { error } = await supabase.from('content_plans').update({ status: 'approved' }).eq('id', planId)
  if (error) throw new Error(error.message)
  const ideas = await supabase.from('posts').select('id, title, film_by, post_on').eq('plan_id', planId).eq('status', 'idea')
  if (ideas.error) throw new Error(ideas.error.message)
  const ready = ideas.data.filter((p) => p.film_by && p.post_on)
  if (ready.length) {
    const moved = await supabase.from('posts').update({ status: 'planned' }).in('id', ready.map((p) => p.id))
    if (moved.error) throw new Error(moved.error.message)
  }
  const needDates = ideas.data.filter((p) => !(p.film_by && p.post_on)).map((p) => p.title as string)
  const week = await runPlanner('week', today)
  return { planned: ready.length, needDates, week }
}
