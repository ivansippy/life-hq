import { useState } from 'react'
import { supabase } from './lib/supabase'

export default function Login() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function send(e: React.FormEvent) {
    e.preventDefault()
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
    })
    if (error) setError(error.message)
    else setSent(true)
  }

  return (
    <main className="min-h-screen grid place-items-center bg-zinc-950 text-zinc-100 p-6">
      <form onSubmit={send} className="w-full max-w-sm space-y-4">
        <h1 className="text-2xl font-semibold">Life HQ</h1>
        {sent ? (
          <p className="text-zinc-400">Check your email for the login link.</p>
        ) : (
          <>
            <input
              type="email" required value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@email.com"
              className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2"
            />
            <button className="w-full rounded-lg bg-emerald-500 text-zinc-950 font-medium py-2">
              Send login link
            </button>
            {error && <p className="text-red-400 text-sm">{error}</p>}
          </>
        )}
      </form>
    </main>
  )
}