import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { supabase } from '../lib/supabase'
import { cx, surface } from '../lib/styles'
import { Button, ErrorText, Muted } from '../components/ui'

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
    if (!id) return // shown below without storing it in state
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

  const shownError = error || (id ? '' : 'Missing authorization_id')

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
    <main className="grid min-h-screen place-items-center p-6">
      <div className={cx(surface, 'w-full max-w-sm space-y-5 p-6')}>
        <h1 className="text-xl font-semibold tracking-tight">Connect to Life HQ</h1>
        {shownError && <ErrorText>{shownError}</ErrorText>}
        {!details && !shownError && <Muted>Loading…</Muted>}
        {details && (
          <>
            <p className="text-sm leading-relaxed text-zinc-300">
              <span className="font-medium">{appName}</span> wants to read and update your Life HQ:
              tasks, projects, sponsors, money, trips and your profile.
            </p>
            {details.scope && <p className="text-xs text-zinc-500">Scopes: {details.scope}</p>}
            <div className="flex gap-2">
              <Button onClick={() => decide(false)} disabled={busy} className="flex-1">
                Deny
              </Button>
              <Button variant="primary" onClick={() => decide(true)} disabled={busy} className="flex-1">
                Approve
              </Button>
            </div>
          </>
        )}
      </div>
    </main>
  )
}