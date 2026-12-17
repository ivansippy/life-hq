import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { json } from './http.ts'

export type Caller = { supabase: SupabaseClient; userId: string; today: string; isCron: boolean }

/** Who's calling: the 4:30am scheduler (shared secret) or the app (user login). */
export async function getCaller(req: Request): Promise<Caller | Response> {
  const url = Deno.env.get('SUPABASE_URL')!
  const secret = Deno.env.get('CRON_SECRET')

  if (secret && req.headers.get('x-cron-secret') === secret) {
    return {
      // Service role bypasses RLS: always filter by userId
      supabase: createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!),
      userId: Deno.env.get('OWNER_USER_ID')!,
      today: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Denver' }),
      isCron: true,
    }
  }

  const supabase = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Not signed in' }, 401)

  const body = await req.json().catch(() => ({}))
  if (typeof body.today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.today)) {
    return json({ error: 'Bad date' }, 400)
  }
  return { supabase, userId: user.id, today: body.today, isCron: false }
}