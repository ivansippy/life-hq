import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'

/** Active learnings for these scopes (plus 'general'), formatted to append to a system prompt. */
export async function learningsFor(supabase: SupabaseClient, userId: string, scopes: string[]) {
  const { data } = await supabase
    .from('learnings')
    .select('scope, insight')
    .eq('user_id', userId)
    .eq('status', 'active')
    .in('scope', ['general', ...scopes])
    .order('updated_at', { ascending: false })
    .limit(40)

  if (!data?.length) return ''
  return `\n\nWhat Life HQ has learned about how Ivan works (follow these):\n${data
    .map((l) => `- ${l.insight}`)
    .join('\n')}`
}