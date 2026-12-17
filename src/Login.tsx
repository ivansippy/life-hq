import { useState } from 'react'
import { supabase } from './lib/supabase'
import { Button, Input } from './components/ui'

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
    <main className="grid min-h-screen place-items-center p-6">
      <form onSubmit={signIn} className="w-full max-w-sm space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Life HQ</h1>
          <p className="text-sm text-zinc-500">Sign in to continue.</p>
        </div>
        <div className="space-y-3">
          <Input
            type="email" autoComplete="username" required placeholder="Email" aria-label="Email"
            value={email} onChange={(e) => setEmail(e.target.value)} className="w-full"
          />
          <Input
            type="password" autoComplete="current-password" required placeholder="Password" aria-label="Password"
            value={password} onChange={(e) => setPassword(e.target.value)} className="w-full"
          />
        </div>
        <div className="space-y-2">
          <Button variant="primary" className="w-full">Log in</Button>
          <Button type="button" variant="ghost" onClick={sendLink} className="w-full">
            Email me a login link instead
          </Button>
        </div>
        {msg && <p className="text-center text-sm text-zinc-400">{msg}</p>}
      </form>
    </main>
  )
}
