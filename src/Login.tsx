import { useState } from 'react'
import { supabase } from './lib/supabase'

const input = 'w-full rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')

  async function signIn(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setMsg(error.message)
  }

  async function sendLink() {
    if (!email) return setMsg('Enter your email first')
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
    })
    setMsg(error ? error.message : 'Check your email for the login link')
  }

  return (
    <main className="min-h-screen grid place-items-center bg-zinc-950 text-zinc-100 p-6">
      <form onSubmit={signIn} className="w-full max-w-sm space-y-4">
        <h1 className="text-2xl font-semibold">Life HQ</h1>
        <input
          type="email" autoComplete="username" required placeholder="you@email.com"
          value={email} onChange={(e) => setEmail(e.target.value)} className={input}
        />
        <input
          type="password" autoComplete="current-password" required placeholder="Password"
          value={password} onChange={(e) => setPassword(e.target.value)} className={input}
        />
        <button className="w-full rounded-lg bg-emerald-500 text-zinc-950 font-medium py-2">Log in</button>
        <button type="button" onClick={sendLink} className="w-full text-sm text-zinc-500">
          Email me a login link instead
        </button>
        {msg && <p className="text-sm text-zinc-400">{msg}</p>}
      </form>
    </main>
  )
}