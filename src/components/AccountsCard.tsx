import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { localDate, money } from '../lib/format'
import { dayMonth } from '../lib/dates'
import { cx, surface } from '../lib/styles'
import { ACCOUNTS, loadBalances, type Account, type Balance } from '../lib/accounts'
import { Button, ErrorText, Input, Muted } from './ui'

/**
 * Racing and personal bank balances. `version` changes whenever income or
 * expenses change on the page, so the balances reload.
 */
export default function AccountsCard({ version }: { version: number }) {
  const [balances, setBalances] = useState<Balance[] | null>(null)
  const [editing, setEditing] = useState<Account | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(0)

  useEffect(() => {
    loadBalances()
      .then((b) => {
        setBalances(b)
        setError('')
      })
      .catch((e: Error) => setError(e.message))
  }, [version, saved])

  return (
    <section className="grid grid-cols-2 gap-3">
      {error && <div className="col-span-2"><ErrorText>{error}</ErrorText></div>}
      {ACCOUNTS.map(({ value, label }) => {
        const b = balances?.find((x) => x.account === value)
        return (
          <div key={value} className={cx(surface, 'space-y-2 p-4', editing === value && 'col-span-2')}>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm text-zinc-400">{label}</p>
              {editing !== value && (
                <button onClick={() => setEditing(value)} className="text-xs text-zinc-500 hover:text-zinc-200">
                  {b?.current == null ? 'Set balance' : 'Adjust'}
                </button>
              )}
            </div>

            {balances === null ? (
              <Muted>Loading…</Muted>
            ) : b?.current == null ? (
              <p className="text-sm text-zinc-500">Not set yet</p>
            ) : (
              <>
                <p className={cx('text-xl font-semibold tracking-tight tabular-nums', b.current < 0 && 'text-red-400')}>
                  {money(b.current)}
                </p>
                <p className="text-xs text-zinc-500">
                  Set {dayMonth(localDate(new Date(b.checkpoint!.created_at)))}
                  {(b.inSince > 0 || b.outSince > 0) && `, ${changeSince(b)}`}
                </p>
              </>
            )}

            {editing === value && (
              <AdjustForm
                account={value}
                current={b?.current ?? null}
                onCancel={() => setEditing(null)}
                onSaved={() => {
                  setEditing(null)
                  setSaved((n) => n + 1)
                }}
              />
            )}
          </div>
        )
      })}
    </section>
  )
}

function changeSince(b: Balance) {
  const parts = []
  if (b.inSince > 0) parts.push(`+${money(b.inSince)}`)
  if (b.outSince > 0) parts.push(`−${money(b.outSince)}`)
  return parts.join(' ') + ' since'
}

/** Type in what the bank shows right now. Saved as a new checkpoint; earlier ones are kept. */
function AdjustForm({
  account,
  current,
  onSaved,
  onCancel,
}: {
  account: Account
  current: number | null
  onSaved: () => void
  onCancel: () => void
}) {
  const [amount, setAmount] = useState(current == null ? '' : current.toFixed(2))
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const n = Number(amount)
    if (!amount.trim() || !Number.isFinite(n)) return setError('Enter the balance your bank shows')
    const { error } = await supabase
      .from('account_balances')
      .insert({ account, balance: Math.round(n * 100) / 100, note: note.trim() || null })
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <form onSubmit={save} className="space-y-2 pt-1">
      <p className="text-xs text-zinc-500">What your bank shows right now. Income and expenses you log after this move it.</p>
      <div className="flex flex-wrap gap-2">
        <Input
          type="number"
          inputMode="decimal"
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="Balance"
          aria-label="Balance"
          className="w-36"
          autoFocus
        />
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="min-w-0 flex-1" />
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex gap-2">
        <Button size="sm" variant="primary">Save</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}
