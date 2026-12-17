import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const input = 'w-full rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2'

export default function Settings() {
  const [aboutMe, setAboutMe] = useState('')
  const [weekday, setWeekday] = useState('4')
  const [weekend, setWeekend] = useState('2')
  const [profileMsg, setProfileMsg] = useState('')
  const [password, setPassword] = useState('')
  const [pwMsg, setPwMsg] = useState('')

  useEffect(() => {
    supabase
      .from('settings')
      .select('about_me, weekday_minutes, weekend_minutes')
      .single()
      .then(({ data }) => {
        if (!data) return
        setAboutMe(data.about_me ?? '')
        setWeekday(String(data.weekday_minutes / 60))
        setWeekend(String(data.weekend_minutes / 60))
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
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <form onSubmit={saveProfile} className="space-y-3">
        <label className="block text-sm text-zinc-400">
          About me (Claude reads this when planning)
          <textarea
            rows={10} value={aboutMe} onChange={(e) => setAboutMe(e.target.value)}
            className={`${input} mt-1 text-sm`}
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm text-zinc-400">
            Weekday work hours
            <input type="number" step="0.5" value={weekday} onChange={(e) => setWeekday(e.target.value)} className={`${input} mt-1`} />
          </label>
          <label className="text-sm text-zinc-400">
            Weekend work hours
            <input type="number" step="0.5" value={weekend} onChange={(e) => setWeekend(e.target.value)} className={`${input} mt-1`} />
          </label>
        </div>
        <button className="rounded-lg bg-emerald-500 text-zinc-950 font-medium px-4 py-2">Save</button>
        {profileMsg && <p className="text-sm text-zinc-400">{profileMsg}</p>}
      </form>

      <form onSubmit={savePassword} className="space-y-3 max-w-sm">
        <label className="block text-sm text-zinc-400">
          Change password
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${input} mt-1`} />
        </label>
        <button className="rounded-lg bg-zinc-800 px-4 py-2">Update password</button>
        {pwMsg && <p className="text-sm text-zinc-400">{pwMsg}</p>}
      </form>
    </div>
  )
}