import { supabase } from './supabase'

export type Account = 'racing' | 'personal'

export const ACCOUNTS = [
  { value: 'racing', label: 'Racing' },
  { value: 'personal', label: 'Personal' },
] as const

/** Best guess for where income landed. Sponsor money is racing, the rest personal. */
export const incomeAccount = (source: string): Account => (source === 'sponsor' ? 'racing' : 'personal')

/** Best guess for which account paid. Race costs and anything on a trip are racing. */
export const expenseAccount = (category: string, onTrip = false): Account =>
  onTrip || ['entry_fees', 'equipment', 'travel', 'lodging'].includes(category) ? 'racing' : 'personal'

export type Balance = {
  account: Account
  /** null when no balance has been set yet */
  current: number | null
  checkpoint: { balance: number; note: string | null; created_at: string } | null
  inSince: number
  outSince: number
}

/**
 * Current balance per account: latest checkpoint, plus income and minus expenses
 * logged for that account after it. Derived from rows, never stored.
 */
export async function loadBalances(): Promise<Balance[]> {
  const cps = await supabase
    .from('account_balances')
    .select('account, balance, note, created_at')
    .order('created_at', { ascending: false })
    .limit(50)
  if (cps.error) throw new Error(cps.error.message)

  return Promise.all(
    ACCOUNTS.map(async ({ value: account }) => {
      const cp = cps.data.find((c) => c.account === account)
      if (!cp) return { account, current: null, checkpoint: null, inSince: 0, outSince: 0 }

      const [inc, exp] = await Promise.all([
        supabase.from('income').select('amount').eq('account', account).gt('created_at', cp.created_at),
        supabase.from('expenses').select('amount').eq('account', account).gt('created_at', cp.created_at),
      ])
      const err = inc.error ?? exp.error
      if (err) throw new Error(err.message)

      const sum = (rows: { amount: number | string }[]) => rows.reduce((t, r) => t + Number(r.amount), 0)
      const inSince = sum(inc.data ?? [])
      const outSince = sum(exp.data ?? [])
      const balance = Number(cp.balance)
      return {
        account,
        current: balance + inSince - outSince,
        checkpoint: { balance, note: cp.note, created_at: cp.created_at },
        inSince,
        outSince,
      }
    }),
  )
}
