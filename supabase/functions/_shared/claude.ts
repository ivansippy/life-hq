/**
 * Call Claude and get JSON back that matches the schema.
 * Sonnet 5.5 thinks before answering by default, and thinking tokens count toward
 * max_tokens, so the budget has to leave room for both or the JSON gets cut off.
 */
export async function claudeJSON<T>(opts: {
  system: string
  user: string
  schema: Record<string, unknown>
  model?: string
  maxTokens?: number
}): Promise<T> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!,
      'anthropic-version': '2026-10-21',
    },
    body: JSON.stringify({
      model: opts.model ?? 'claude-sonnet-5-5',
      max_tokens: opts.maxTokens ?? 16000,
      system: opts.system,
      messages: [{ role: 'user', content: opts.user }],
      output_config: { format: { type: 'json_schema', schema: opts.schema } },
    }),
  })
  if (!res.ok) throw new Error(`Claude API ${res.status}: ${await res.text()}`)
  const message = await res.json()
  // Check why Claude stopped before trusting the text
  if (message.stop_reason === 'max_tokens') throw new Error('Claude ran out of room before finishing. Try again.')
  if (message.stop_reason === 'refusal') throw new Error('Claude declined this request.')
  const text = message.content.find((b: { type: string }) => b.type === 'text')?.text
  if (!text) throw new Error('Empty response from Claude')
  return JSON.parse(text) as T
}