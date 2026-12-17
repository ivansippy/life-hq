import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import Card from './Card'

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

  return (
    <Card title="Inbox">
      {items === null && !error && <p className="text-sm text-zinc-500">Loading…</p>}

      {items !== null && sorted.length === 0 && (
        <p className="text-sm text-zinc-400">Nothing waiting on you. Next sweep at 5:47am or 12:47pm.</p>
      )}

      <ul className="space-y-1">
        {sorted.map((i) => {
          const open = openId === i.id
          const draftUrl = safeLink(i.draft_url)
          const threadUrl = safeLink(i.thread_url)
          return (
            <li key={i.id} className="rounded-lg bg-zinc-950/60">
              <button
                onClick={() => setOpenId(open ? null : i.id)}
                className="w-full text-left px-3 py-2 space-y-0.5"
              >
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {i.priority === 'high' && (
                    <span className="rounded bg-red-900/50 px-1.5 text-xs text-red-300">high</span>
                  )}
                  {i.needs_decision && (
                    <span className="rounded bg-amber-900/50 px-1.5 text-xs text-amber-300">your call</span>
                  )}
                  <span className="font-medium">{i.from_name || i.from_email || 'Unknown sender'}</span>
                  <span className="text-zinc-400 truncate">{i.subject || '(no subject)'}</span>
                </div>
                {i.summary && <p className={`text-sm text-zinc-500 ${open ? '' : 'truncate'}`}>{i.summary}</p>}
              </button>

              {open && (
                <div className="px-3 pb-3 space-y-2 text-sm">
                  {i.why && <p className="text-zinc-300">{i.why}</p>}
                  {i.draft_body && (
                    <p className="whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-300">
                      {i.draft_body}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    {draftUrl && (
                      <a href={draftUrl} target="_blank" rel="noopener noreferrer" className="text-emerald-400 hover:text-emerald-300">
                        Open draft in Gmail
                      </a>
                    )}
                    {threadUrl && (
                      <a href={threadUrl} target="_blank" rel="noopener noreferrer" className="text-zinc-400 hover:text-zinc-200">
                        Open email
                      </a>
                    )}
                    <span className="ml-auto flex gap-2">
                      <button
                        onClick={() => setStatus(i.id, 'done')}
                        className="rounded-lg bg-zinc-800 px-3 py-1 text-zinc-200 hover:bg-zinc-700"
                      >
                        Sent / handled
                      </button>
                      <button
                        onClick={() => setStatus(i.id, 'dismissed')}
                        className="rounded-lg px-3 py-1 text-zinc-500 hover:text-zinc-300"
                      >
                        Dismiss
                      </button>
                    </span>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {error && <p className="text-sm text-red-400">{error}</p>}
    </Card>
  )
}
