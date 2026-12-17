import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Settings() {
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < 10) return setMsg('Use at least 10 characters')
    const { error } = await supabase.auth.updateUser({ password })
    setMsg(error ? error.message : 'Password saved')
    setPassword('')
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <form onSubmit={save} className="space-y-3 max-w-sm">
        <label className="block text-sm text-zinc-400">
          Set or change password
          <input
            type="password" autoComplete="new-password" value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2"
          />
        </label>
        <button className="rounded-lg bg-emerald-500 text-zinc-950 font-medium px-4 py-2">Save</button>
        {msg && <p className="text-sm text-zinc-400">{msg}</p>}
      </form>
    </div>
  )
}