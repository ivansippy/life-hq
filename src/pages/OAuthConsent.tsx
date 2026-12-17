import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { supabase } from '../lib/supabase'

type Details = {
  authorization_id: string
  client?: { name?: string; client_name?: string }
  scope?: string
}

export default function OAuthConsent() {
  const [params] = useSearchParams()
  const id = params.get('authorization_id')
  const [details, setDetails] = useState<Details | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!id) {
      setError('Missing authorization_id')
      return
    }
    supabase.auth.oauth.getAuthorizationDetails(id).then(({ data, error }) => {
      if (error) return setError(error.message)
      // Already approved before: Supabase hands back a redirect instead of details
      if (data && !('authorization_id' in data) && 'redirect_url' in data) {
        window.location.assign((data as { redirect_url: string }).redirect_url)
        return
      }
      setDetails(data as Details)
    })
  }, [id])

  async function decide(approve: boolean) {
    if (!id) return
    setBusy(true)
    const { error } = approve
      ? await supabase.auth.oauth.approveAuthorization(id)
      : await supabase.auth.oauth.denyAuthorization(id)
    // On success, supabase-js redirects the browser back to Claude
    if (error) {
      setBusy(false)
      setError(error.message)
    }
  }

  const appName = details?.client?.name ?? details?.client?.client_name ?? 'An app'

  return (
    <main className="min-h-screen grid place-items-center bg-zinc-950 text-zinc-100 p-6">
      <div className="w-full max-w-sm rounded-xl bg-zinc-900 p-6 space-y-4">
        <h1 className="text-xl font-semibold">Connect to Life HQ</h1>
        {error && <p className="text-sm text-red-400">{error}</p>}
        {!details && !error && <p className="text-sm text-zinc-500">Loading…</p>}
        {details && (
          <>
            <p className="text-sm text-zinc-300">
              <span className="font-medium">{appName}</span> wants to read and update your Life HQ:
              tasks, projects, sponsors, money, trips and your profile.
            </p>
            {details.scope && <p className="text-xs text-zinc-500">Scopes: {details.scope}</p>}
            <div className="flex gap-2">
              <button
                onClick={() => decide(true)} disabled={busy}
                className="flex-1 rounded-lg bg-emerald-500 text-zinc-950 font-medium py-2 disabled:opacity-50"
              >
                Approve
              </button>
              <button
                onClick={() => decide(false)} disabled={busy}
                className="flex-1 rounded-lg bg-zinc-800 py-2 disabled:opacity-50"
              >
                Deny
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  )
}