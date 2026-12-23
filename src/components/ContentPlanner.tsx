import { useCallback, useEffect, useState } from 'react'
import { Camera } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { dayMonth, monthRange } from '../lib/dates'
import { cx, label, surface } from '../lib/styles'
import {
  approvePlan, type ContentPlan, METRICS, type Post, POST_FIELDS, POST_KINDS, POST_STATUSES, type PostKind,
  type PostStatus, runPlanner, type Shot, SHOT_FIELDS, STATUS_TONE, weekSummary,
} from '../lib/content'
import { Badge, Button, Checkbox, ErrorText, Field, Input, Muted, Segmented, Select, Textarea } from './ui'

type Which = 'this' | 'next'
const MONTHS = [
  { value: 'this', label: 'This month' },
  { value: 'next', label: 'Next month' },
] as const

/** The Content tab on Sponsors: a month's direction, its posts and their shots. */
export default function ContentPlanner({ today }: { today: string }) {
  const [which, setWhich] = useState<Which>('this')
  const [plan, setPlan] = useState<ContentPlan | null>(null)
  const [posts, setPosts] = useState<Post[]>([])
  const [shots, setShots] = useState<Shot[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  const thisMonth = monthRange(today)
  const month = which === 'this' ? thisMonth : monthRange(thisMonth.end)

  // Fetch only returns data; apply puts it in state
  const fetchData = useCallback(async () => {
    const planRes = await supabase.from('content_plans').select('id, month, direction, formats, rules, status, review')
      .eq('month', month.start).maybeSingle()
    if (planRes.error) return { error: planRes.error.message }
    const inMonth = `and(post_on.gte.${month.start},post_on.lt.${month.end})`
    const postRes = await supabase.from('posts').select(POST_FIELDS)
      .or(planRes.data ? `plan_id.eq.${planRes.data.id},${inMonth}` : inMonth)
      .order('post_on', { nullsFirst: false })
    if (postRes.error) return { error: postRes.error.message }
    const list = postRes.data as unknown as Post[]
    const shotRes = list.length
      ? await supabase.from('shots').select(SHOT_FIELDS).in('post_id', list.map((p) => p.id)).order('sort')
      : { data: [], error: null }
    if (shotRes.error) return { error: shotRes.error.message }
    return { plan: planRes.data as ContentPlan | null, posts: list, shots: shotRes.data as Shot[] }
  }, [month.start, month.end])
  const apply = useCallback((r: Awaited<ReturnType<typeof fetchData>>) => {
    if ('error' in r) return setError(r.error ?? 'Load failed')
    setError('')
    setPlan(r.plan)
    setPosts(r.posts)
    setShots(r.shots)
  }, [])
  const load = () => fetchData().then(apply)

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

  async function approve() {
    if (!plan) return
    setBusy(true)
    setMsg('Approving and planning shots…')
    try {
      const r = await approvePlan(plan.id, today)
      setMsg(
        `Approved: ${r.planned} posts planned. ${weekSummary(r.week)}.` +
          (r.needDates.length ? ` Still ideas, add dates first: ${r.needDates.join(', ')}.` : ''),
      )
    } catch (e) {
      setMsg('')
      setError((e as Error).message)
    }
    setBusy(false)
    load()
  }

  async function planShots() {
    setBusy(true)
    setMsg('Planning shots…')
    try {
      setMsg(weekSummary(await runPlanner('week', today)))
    } catch (e) {
      setMsg('')
      setError((e as Error).message)
    }
    setBusy(false)
    load()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented options={MONTHS} value={which} onChange={(w) => { setWhich(w); setOpen(null) }} />
        <Button size="sm" onClick={planShots} disabled={busy}>
          <Camera className="size-4" />
          {busy ? 'Working…' : 'Plan shots'}
        </Button>
      </div>
      {msg && <p className="text-sm text-zinc-400">{msg}</p>}
      {error && <ErrorText>{error}</ErrorText>}

      <section className={cx(surface, 'space-y-3 p-4 sm:p-5')}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-medium">{month.name}</h2>
          {plan && <Badge tone={plan.status === 'approved' ? 'green' : plan.status === 'draft' ? 'amber' : 'muted'}>{label(plan.status)}</Badge>}
          {plan?.status === 'draft' && (
            <Button size="sm" variant="primary" className="ml-auto" onClick={approve} disabled={busy}>
              Approve
            </Button>
          )}
        </div>
        {plan ? (
          <>
            {plan.direction && <p className="whitespace-pre-wrap text-sm text-zinc-300">{plan.direction}</p>}
            {plan.formats.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {plan.formats.map((f) => (
                  <span key={f.name} title={f.description}><Badge>{f.name}</Badge></span>
                ))}
              </div>
            )}
            {plan.rules.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-zinc-400">
                {plan.rules.map((r) => <li key={r}>{r}</li>)}
              </ul>
            )}
          </>
        ) : (
          <Muted>No plan for this month yet. Claude drafts next month on the 24th, or ask Claude to run plan_content.</Muted>
        )}
      </section>

      {posts.length === 0 ? (
        <Muted>No posts this month.</Muted>
      ) : (
        <ul className={cx(surface, 'divide-y divide-white/[0.04]')}>
          {posts.map((p) => {
            const list = shots.filter((s) => s.post_id === p.id)
            const counted = list.filter((s) => s.status !== 'skipped')
            const captured = counted.filter((s) => s.status === 'captured').length
            return (
              <li key={p.id}>
                <button onClick={() => setOpen(open === p.id ? null : p.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                  <span className="w-12 shrink-0 text-xs text-zinc-500 tabular-nums">{p.post_on ? dayMonth(p.post_on) : 'No date'}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{p.title ?? 'Untitled post'}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5">
                      {p.kind && <Badge tone="muted">{label(p.kind)}</Badge>}
                      {p.sponsors && <Badge>{p.sponsors.name}</Badge>}
                      <Badge tone={STATUS_TONE[p.status]}>{label(p.status)}</Badge>
                      {p.hold_reason && <Badge tone="amber">On hold</Badge>}
                      {p.at_risk && <Badge tone="red">At risk</Badge>}
                    </span>
                  </span>
                  {counted.length > 0 && (
                    <span className="shrink-0 text-xs text-zinc-500 tabular-nums">{captured}/{counted.length}</span>
                  )}
                </button>
                {open === p.id && <PostEditor post={p} shots={list} onSaved={load} />}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v))
const str = (v: number | null) => (v === null || v === undefined ? '' : String(v))

function PostEditor({ post, shots, onSaved }: { post: Post; shots: Shot[]; onSaved: () => void }) {
  const [title, setTitle] = useState(post.title ?? '')
  const [kind, setKind] = useState<PostKind>(post.kind ?? 'reel')
  const [status, setStatus] = useState<PostStatus>(post.status)
  const [postOn, setPostOn] = useState(post.post_on ?? '')
  const [filmBy, setFilmBy] = useState(post.film_by ?? '')
  const [hold, setHold] = useState(post.hold_reason ?? '')
  const [caption, setCaption] = useState(post.caption ?? '')
  const [url, setUrl] = useState(post.url ?? '')
  const [nums, setNums] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(METRICS.map((m) => [m, str(post[m])])),
    avg_watch_seconds: str(post.avg_watch_seconds),
  }))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setSaving(true)
    const { error } = await supabase.from('posts').update({
      title: title.trim() || null,
      kind,
      status,
      post_on: postOn || null,
      film_by: filmBy || null,
      hold_reason: hold.trim() || null,
      caption: caption.trim() || null,
      url: url.trim() || null,
      ...Object.fromEntries(Object.entries(nums).map(([k, v]) => [k, numOrNull(v)])),
    }).eq('id', post.id)
    setSaving(false)
    if (error) return setError(error.message)
    onSaved()
  }

  async function toggleShot(s: Shot) {
    const { error } = await supabase.from('shots').update({ status: s.status === 'captured' ? 'todo' : 'captured' }).eq('id', s.id)
    if (error) setError(error.message)
    onSaved()
  }

  return (
    <form onSubmit={save} className="space-y-4 border-t border-white/[0.04] px-4 py-4">
      {(post.hook || post.concept || post.ending) && (
        <div className="space-y-1 text-sm">
          {post.hook && <p><span className="text-zinc-500">Hook: </span>{post.hook}</p>}
          {post.concept && <p><span className="text-zinc-500">Concept: </span>{post.concept}</p>}
          {post.ending && <p><span className="text-zinc-500">Ending: </span>{post.ending}</p>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Title" className="col-span-2">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full" />
        </Field>
        <Field label="Kind">
          <Select value={kind} onChange={(e) => setKind(e.target.value as PostKind)} className="w-full">
            {POST_KINDS.map((k) => <option key={k} value={k}>{label(k)}</option>)}
          </Select>
        </Field>
        <Field label="Status">
          <Select value={status} onChange={(e) => setStatus(e.target.value as PostStatus)} className="w-full">
            {POST_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </Select>
        </Field>
        <Field label="Film by">
          <Input type="date" value={filmBy} onChange={(e) => setFilmBy(e.target.value)} className="w-full" />
        </Field>
        <Field label="Post on">
          <Input type="date" value={postOn} onChange={(e) => setPostOn(e.target.value)} className="w-full" />
        </Field>
        <Field label="On hold because (leave empty if not)" className="col-span-2">
          <Input value={hold} onChange={(e) => setHold(e.target.value)} className="w-full" />
        </Field>
        <Field label="Caption" className="col-span-2">
          <Textarea rows={4} value={caption} onChange={(e) => setCaption(e.target.value)} className="w-full" />
        </Field>
      </div>

      {status === 'posted' && (
        <div className="space-y-3">
          <p className="text-sm text-zinc-400">Numbers (leave blank if you don't know)</p>
          <Field label="Link">
            <Input type="url" value={url} onChange={(e) => setUrl(e.target.value)} className="w-full" />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            {[...METRICS, 'avg_watch_seconds' as const].map((m) => (
              <Field key={m} label={m === 'avg_watch_seconds' ? 'Avg watch (s)' : label(m)}>
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={nums[m]}
                  onChange={(e) => setNums({ ...nums, [m]: e.target.value })}
                  className="w-full"
                />
              </Field>
            ))}
          </div>
        </div>
      )}

      {shots.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm text-zinc-400">Shots</p>
          <ul className="space-y-1">
            {shots.map((s) => (
              <li key={s.id} className="flex items-start gap-3 py-1">
                <Checkbox checked={s.status === 'captured'} onChange={() => toggleShot(s)} label={s.description} />
                <span className={cx('min-w-0 flex-1 text-sm', s.status !== 'todo' && 'text-zinc-500', s.status === 'captured' && 'line-through')}>
                  {s.description}
                </span>
                <span className="shrink-0 text-xs text-zinc-500">
                  {s.status === 'skipped' ? 'Skipped' : s.scheduled_for ? dayMonth(s.scheduled_for) : 'No day'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex justify-end">
        <Button variant="primary" disabled={saving}>{saving ? 'Saving…' : 'Save post'}</Button>
      </div>
    </form>
  )
}
