import { useEffect, useState } from 'react'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { buttonClass, cx } from '../lib/styles'
import Card from './Card'
import { Badge, Button, ErrorText, Muted } from './ui'

type InboxItem = {
  id: string
  from_name: string | null
  from_email: string | null
  subject: string | null
  summary: string | null
  why: string | null
  priority: 'high' | 'normal' | null
  draft_body: string | null
  draft_url: string | null
  thread_url: string | null
  needs_decision: boolean
  received_at: string | null
  created_at: string
}

// Links come from email content via Claude, so only render real https links
const safeLink = (url: string | null) => (url?.startsWith('https://') ? url : null)

export default function InboxCard({ today }: { today: string }) {
  const [items, setItems] = useState<InboxItem[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase
      .from('inbox_items')
      .select(
        'id, from_name, from_email, subject, summary, why, priority, draft_body, draft_url, thread_url, needs_decision, received_at, created_at',
      )
      .eq('status', 'open')
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setItems(data)
      })
  }, [today])

  async function setStatus(id: string, status: 'done' | 'dismissed') {
    setError('')
    const { error } = await supabase
      .from('inbox_items')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', id)
    if (error) return setError(error.message)
    setItems((prev) => prev?.filter((i) => i.id !== id) ?? null)
  }

  // High priority first, then newest (by received time, falling back to when it was posted)
  const newest = (i: InboxItem) => Date.parse(i.received_at ?? i.created_at)
  const sorted = [...(items ?? [])].sort(
    (a, b) => Number(b.priority === 'high') - Number(a.priority === 'high') || newest(b) - newest(a),
  )

  const count = sorted.length > 0 ? <span className="text-xs text-zinc-500 tabular-nums">{sorted.length}</span> : null

  return (
    <Card title="Inbox" action={count}>
      {items === null && !error && <Muted>Loading…</Muted>}

      {items !== null && sorted.length === 0 && (
        <Muted>Nothing waiting on you. Next sweep at 5:47am or 12:47pm.</Muted>
      )}

      {sorted.length > 0 && (
        <ul className="-mx-2 space-y-0.5">
          {sorted.map((i) => {
            const open = openId === i.id
            const draftUrl = safeLink(i.draft_url)
            const threadUrl = safeLink(i.thread_url)
            return (
              <li key={i.id} className={cx('rounded-xl transition-colors', open && 'bg-white/[0.03]')}>
                <button
                  onClick={() => setOpenId(open ? null : i.id)}
                  aria-expanded={open}
                  className="flex w-full items-start gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-white/[0.03]"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-zinc-100">
                        {i.from_name || i.from_email || 'Unknown sender'}
                      </span>
                      {i.priority === 'high' && <Badge tone="red">High</Badge>}
                      {i.needs_decision && <Badge tone="amber">Your call</Badge>}
                    </div>
                    <p className="truncate text-sm text-zinc-300">{i.subject || '(no subject)'}</p>
                    {i.summary && (
                      <p className={cx('text-sm text-zinc-500', !open && 'truncate')}>{i.summary}</p>
                    )}
                  </div>
                  <ChevronDown
                    className={cx('mt-0.5 size-4 shrink-0 text-zinc-600 transition-transform', open && 'rotate-180')}
                  />
                </button>

                {open && (
                  <div className="space-y-3 px-2 pb-3 text-sm">
                    {i.why && <p className="leading-relaxed text-zinc-300">{i.why}</p>}
                    {i.draft_body && (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-zinc-500">Draft reply</p>
                        <p className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 leading-relaxed whitespace-pre-wrap text-zinc-300">
                          {i.draft_body}
                        </p>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      {draftUrl && (
                        <a href={draftUrl} target="_blank" rel="noopener noreferrer" className={buttonClass('primary', 'sm')}>
                          Open draft in Gmail
                          <ExternalLink className="size-3.5" />
                        </a>
                      )}
                      {threadUrl && (
                        <a href={threadUrl} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary', 'sm')}>
                          Open email
                          <ExternalLink className="size-3.5" />
                        </a>
                      )}
                      <span className="ml-auto flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setStatus(i.id, 'dismissed')}>
                          Dismiss
                        </Button>
                        <Button size="sm" onClick={() => setStatus(i.id, 'done')}>
                          Sent / handled
                        </Button>
                      </span>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {error && <ErrorText>{error}</ErrorText>}
    </Card>
  )
}
