import { useState } from 'react'
import { CalendarRange } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Button } from './ui'

type Result = { placed: number; atRisk: number; unscheduled: number }

export default function PlanButton({ today, onPlanned }: { today: string; onPlanned: () => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function plan() {
    setBusy(true)
    setMsg('')
    const { data, error } = await supabase.functions.invoke<Result>('plan-schedule', { body: { today } })
    setBusy(false)
    if (error || !data) return setMsg(error?.message ?? 'Planning failed')
    setMsg(
      `Scheduled ${data.placed} tasks` +
        (data.atRisk ? `, ${data.atRisk} at risk` : '') +
        (data.unscheduled ? `, ${data.unscheduled} don't fit in 2 weeks` : ''),
    )
    onPlanned()
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button size="sm" onClick={plan} disabled={busy}>
        <CalendarRange className="size-4" />
        {busy ? 'Planning…' : 'Plan my week'}
      </Button>
      {msg && <span className="text-sm text-zinc-400">{msg}</span>}
    </div>
  )
}
