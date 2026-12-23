import { useCallback, useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { addDays } from '../lib/dates'
import { cx } from '../lib/styles'
import { SHOT_FIELDS, type Shot } from '../lib/content'
import Card from './Card'
import { Badge, Button, Checkbox, ErrorText, Muted } from './ui'

type TodayShot = Shot & { posts: { title: string | null; hold_reason: string | null } | null }
type PostOut = { id: string; title: string | null; kind: string | null; caption: string | null; sponsors: { name: string } | null }

/** What to film today, grouped by post with everyday clips last, plus any post going out today. */
export default function FilmTodayCard({ today }: { today: string }) {
  const [shots, setShots] = useState<TodayShot[]>([])
  const [posts, setPosts] = useState<PostOut[]>([])
  const [copied, setCopied] = useState<string | null>(null)
  const [error, setError] = useState('')

  // Fetch only returns data; apply puts it in state
  const fetchData = useCallback(async () => {
    const [s, p] = await Promise.all([
      supabase.from('shots').select(`${SHOT_FIELDS}, posts ( title, hold_reason )`)
        .eq('scheduled_for', today).neq('status', 'skipped').order('sort'),
      supabase.from('posts').select('id, title, kind, caption, sponsors ( name )')
        .eq('post_on', today).in('status', ['planned', 'filmed', 'edited', 'posted']).is('hold_reason', null),
    ])
    const err = s.error ?? p.error
    if (err) return { error: err.message }
    return { shots: s.data as unknown as TodayShot[], posts: p.data as unknown as PostOut[] }
  }, [today])
  const apply = useCallback((r: Awaited<ReturnType<typeof fetchData>>) => {
    if ('error' in r) return setError(r.error ?? 'Load failed')
    setError('')
    // A post on hold isn't being made right now, so its shots stay off today's list
    setShots(r.shots.filter((s) => !s.posts?.hold_reason))
    setPosts(r.posts)
  }, [])
  const load = () => fetchData().then(apply)

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

  async function save(id: string, patch: Partial<Shot>) {
    const { error } = await supabase.from('shots').update(patch).eq('id', id)
    if (error) setError(error.message)
    load()
  }

  async function copy(p: PostOut) {
    await navigator.clipboard.writeText(p.caption ?? '')
    setCopied(p.id)
    setTimeout(() => setCopied(null), 2000)
  }

  // Group by post; everyday clips (no post) last
  const groups = new Map<string, { title: string; shots: TodayShot[] }>()
  for (const s of [...shots].sort((a, b) => Number(a.post_id === null) - Number(b.post_id === null))) {
    const key = s.post_id ?? 'everyday'
    const title = s.post_id ? s.posts?.title ?? 'Post' : 'Everyday clips'
    groups.set(key, { title, shots: [...(groups.get(key)?.shots ?? []), s] })
  }
  const tomorrow = addDays(today, 1)

  return (
    <Card title="Film today" to="/sponsors?tab=content">
      {error && <ErrorText>{error}</ErrorText>}

      {posts.map((p) => (
        <div key={p.id} className="space-y-2 rounded-xl bg-sky-500/[0.06] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="blue">Posting today</Badge>
            <span className="font-medium">{p.title}</span>
            {p.sponsors && <Badge>{p.sponsors.name}</Badge>}
          </div>
          {p.caption ? (
            <div className="flex items-start gap-2">
              <p className="min-w-0 flex-1 whitespace-pre-wrap text-sm text-zinc-300">{p.caption}</p>
              <Button size="sm" variant="ghost" onClick={() => copy(p)}>
                {copied === p.id ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied === p.id ? 'Copied' : 'Copy'}
              </Button>
            </div>
          ) : (
            <Muted>No caption yet.</Muted>
          )}
        </div>
      ))}

      {groups.size === 0 ? (
        <Muted>Nothing to film today.</Muted>
      ) : (
        [...groups].map(([key, g]) => (
          <div key={key} className="space-y-1">
            <h3 className="text-xs font-medium text-zinc-500">{g.title}</h3>
            <ul className="-mx-1 divide-y divide-white/[0.04]">
              {g.shots.map((s) => {
                const done = s.status === 'captured'
                const canMove = !s.shoot_by || tomorrow <= s.shoot_by
                return (
                  <li key={s.id} className="flex items-start gap-3 px-1 py-2.5">
                    <Checkbox
                      large
                      checked={done}
                      label={s.description}
                      onChange={() => save(s.id, { status: done ? 'todo' : 'captured' })}
                    />
                    <div className="min-w-0 flex-1 pt-1">
                      <p className={cx('text-sm', done && 'text-zinc-500 line-through')}>{s.description}</p>
                      {s.tip && !done && <p className="mt-0.5 text-xs text-zinc-500">{s.tip}</p>}
                    </div>
                    {!done && (
                      <div className="flex shrink-0 gap-0.5 pt-0.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!canMove}
                          title={canMove ? 'Film it tomorrow' : 'Tomorrow is past the last day to film this'}
                          onClick={() => save(s.id, { scheduled_for: tomorrow, pinned: true })}
                        >
                          Tomorrow
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => save(s.id, { status: 'skipped' })}>
                          Skip
                        </Button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        ))
      )}
    </Card>
  )
}
