import { useEffect, useState } from 'react'
import { LogOut } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { cx, surface } from '../lib/styles'
import { Button, Field, Input, PageHeader, Textarea } from '../components/ui'

export default function Settings() {
  const [aboutMe, setAboutMe] = useState('')
  const [weekday, setWeekday] = useState('4')
  const [weekend, setWeekend] = useState('2')
  const [target, setTarget] = useState('')
  const [profileMsg, setProfileMsg] = useState('')
  const [password, setPassword] = useState('')
  const [pwMsg, setPwMsg] = useState('')

  useEffect(() => {
    supabase
      .from('settings')
      .select('about_me, weekday_minutes, weekend_minutes, monthly_target')
      .single()
      .then(({ data }) => {
        if (!data) return
        setAboutMe(data.about_me ?? '')
        setWeekday(String(data.weekday_minutes / 60))
        setWeekend(String(data.weekend_minutes / 60))
        setTarget(String(Number(data.monthly_target)))
      })
  }, [])

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault()
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase
      .from('settings')
      .update({
        about_me: aboutMe,
        weekday_minutes: Math.round(Number(weekday) * 60),
        weekend_minutes: Math.round(Number(weekend) * 60),
        ...(Number(target) > 0 && { monthly_target: Number(target) }),
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', user!.id)
    setProfileMsg(error ? error.message : 'Saved')
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < 10) return setPwMsg('Use at least 10 characters')
    const { error } = await supabase.auth.updateUser({ password })
    setPwMsg(error ? error.message : 'Password saved')
    setPassword('')
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Settings" />

      <form onSubmit={saveProfile} className={cx(surface, 'space-y-4 p-4 sm:p-5')}>
        <div>
          <h2 className="font-medium">Profile</h2>
          <p className="text-sm text-zinc-500">Claude reads this when it plans and writes for you.</p>
        </div>
        <Field label="About me">
          <Textarea rows={10} value={aboutMe} onChange={(e) => setAboutMe(e.target.value)} className="w-full" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Weekday work hours">
            <Input type="number" step="0.5" value={weekday} onChange={(e) => setWeekday(e.target.value)} className="w-full" />
          </Field>
          <Field label="Weekend work hours">
            <Input type="number" step="0.5" value={weekend} onChange={(e) => setWeekend(e.target.value)} className="w-full" />
          </Field>
          <Field label="Monthly income target ($)">
            <Input type="number" inputMode="decimal" step="100" value={target} onChange={(e) => setTarget(e.target.value)} className="w-full" />
          </Field>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="primary">Save</Button>
          {profileMsg && <span className="text-sm text-zinc-400">{profileMsg}</span>}
        </div>
      </form>

      <form onSubmit={savePassword} className={cx(surface, 'space-y-4 p-4 sm:p-5')}>
        <h2 className="font-medium">Password</h2>
        <Field label="New password" className="max-w-sm">
          <Input
            type="password" autoComplete="new-password" value={password}
            onChange={(e) => setPassword(e.target.value)} className="w-full"
          />
        </Field>
        <div className="flex items-center gap-3">
          <Button>Update password</Button>
          {pwMsg && <span className="text-sm text-zinc-400">{pwMsg}</span>}
        </div>
      </form>

      <Button variant="ghost" onClick={() => supabase.auth.signOut()} className="-ml-4">
        <LogOut className="size-4" />
        Sign out
      </Button>
    </div>
  )
}
