import { useCallback, useEffect, useState } from 'react'
import { money } from '../lib/format'
import { monthRange } from '../lib/dates'
import { useToday } from '../lib/useToday'
import { cx, surface } from '../lib/styles'
import { loadPipelineSummary, type PipelineSummary } from '../lib/crm'
import { ErrorText, Progress } from './ui'

/** MRR, open pipeline, won this month, and progress to the monthly target. `version` bumps to reload. */
export default function CrmStats({ version = 0 }: { version?: number }) {
  const today = useToday()
  const { start, end } = monthRange(today)
  const [s, setS] = useState<PipelineSummary | null>(null)
  const [error, setError] = useState('')

  const fetchData = useCallback(
    () => loadPipelineSummary(start, end).then((d) => ({ data: d }), (e: Error) => ({ error: e.message })),
    [start, end],
  )
  const apply = useCallback((r: { data: PipelineSummary } | { error: string }) => {
    if ('error' in r) return setError(r.error)
    setError('')
    setS(r.data)
  }, [])

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply, version])

  if (error) return <ErrorText>{error}</ErrorText>

  const pct = s && s.target > 0 ? Math.min(100, Math.round((s.earnedThisMonth / s.target) * 100)) : 0
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

  return (
    <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat title="MRR" value={s ? money(s.mrr) : '…'} sub={s ? plural(s.activeRetainers, 'retainer') : ''} green />
      <Stat title="Open pipeline" value={s ? money(s.openValue) : '…'} sub={s ? plural(s.openDeals, 'deal') : ''} />
      <Stat title="Won this month" value={s ? money(s.wonThisMonth) : '…'} sub={s ? plural(s.wonDeals, 'deal') : ''} green />
      <div className={cx(surface, 'space-y-2 p-4')}>
        <p className="text-sm text-zinc-400">Monthly target</p>
        <p className="text-xl font-semibold tracking-tight tabular-nums">
          {s ? money(s.earnedThisMonth) : '…'}
          {s && <span className="ml-1 text-sm font-normal text-zinc-500">of {money(s.target)}</span>}
        </p>
        <Progress pct={pct} />
      </div>
    </section>
  )
}

function Stat({ title, value, sub, green }: { title: string; value: string; sub: string; green?: boolean }) {
  return (
    <div className={cx(surface, 'space-y-1 p-4')}>
      <p className="text-sm text-zinc-400">{title}</p>
      <p className={cx('text-xl font-semibold tracking-tight tabular-nums', green && 'text-emerald-400')}>{value}</p>
      <p className="text-xs text-zinc-500">{sub}</p>
    </div>
  )
}
