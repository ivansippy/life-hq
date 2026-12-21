import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { cors, json } from '../_shared/http.ts'
import { getCaller } from '../_shared/auth.ts'
import { claudeJSON } from '../_shared/claude.ts'
import { addDays } from '../_shared/scheduler.ts'
import { learningsFor } from '../_shared/learnings.ts'

type Track = 'client' | 'job' | 'sponsor'
const TRACKS: Track[] = ['client', 'job', 'sponsor']
const HOW_MANY: Record<Track, number> = { client: 5, job: 3, sponsor: 5 }
const LABEL: Record<Track, string> = {
  client: 'Waterfall Digital client',
  job: 'part-time remote job',
  sponsor: 'racing sponsor',
}

// Ivan's outreach rules, per track (from his own edits and preferences)
const VOICE: Record<Track, string> = {
  client: `Cold email from Ivan (Waterfall Digital) to a local organization.
- Lead with locality and community: he grew up in Durango and works locally.
- NEVER claim or imply he visited, reviewed or noticed problems with their website. Just introduce himself and offer help.
- Nonprofits: mission and impact framing. Small businesses: practical friction reduction (time saved, fewer headaches).
- No credential dumps, no diagnostic lists, no salesy tone. Close with a low-pressure ask for a quick call or coffee.
- Under 120 words. Short, plain subject line. Sign: Ivan Sippy, Waterfall Digital, waterfalldigital.co`,
  job: `Short application note or intro message for this specific role.
- Lead with fit for the role. Mention React/Next.js/TypeScript/Supabase and IT experience only where relevant.
- His athlete and Durango background is genuine context, not a gimmick. Be upfront about wanting part-time or flexible hours.
- Under 150 words. Subject: role title plus his name. Sign: Ivan Sippy, github.com/ivansippy`,
  sponsor: `Soft intro that opens a conversation. NOT a direct ask for support.
- One flowing paragraph telling his story in order: Durango Devo from age 4, junior ranks and 2x Team USA Worlds selections, Colorado Mesa University (CIS degree, four collegiate titles), 2026 Elite breakthrough (wins at Canmore and the Soldier Hollow US Pro Cup, an Elite Nationals podium, his first World Cups, 26th at Lake Placid), then 2nd at Elite Cyclocross Nationals.
- Mission led: World Cups, giving back to Durango Devo, and above all racing the 2030 World Championships at home in Durango, which his family helped bring here.
- Frame 2027 softly: "hoping to race a World Cup season with some other key off-road events in the U.S."
- Connect specifically and honestly to this brand's product or story. Favor content-driven partnership ideas.
- Never use "privateer". Never name other sponsors or deals. No UCI ranking line.
- Email: say his racing resume is attached. Instagram DM: shorter, offer to send the resume.
- Concise, authentic, not oversold. Sign with just: Ivan`,
}

type Lead = {
  name: string
  contact_name: string
  contact_email: string
  contact_channel: string
  url: string
  why: string
  source_urls: string[]
  draft_subject: string
  draft_body: string
}

const LEADS_SCHEMA = {
  type: 'object',
  properties: {
    leads: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          contact_name: { type: 'string' },
          contact_email: { type: 'string' },
          contact_channel: { type: 'string', enum: ['email', 'form', 'instagram', 'linkedin', 'other'] },
          url: { type: 'string' },
          why: { type: 'string' },
          source_urls: { type: 'array', items: { type: 'string' } },
          draft_subject: { type: 'string' },
          draft_body: { type: 'string' },
        },
        required: ['name', 'contact_name', 'contact_email', 'contact_channel', 'url', 'why', 'source_urls', 'draft_subject', 'draft_body'],
        additionalProperties: false,
      },
    },
  },
  required: ['leads'],
  additionalProperties: false,
}

/** Step 1: Claude researches with web search. Returns notes with source URLs inline. */
async function research(system: string, prompt: string) {
  const messages: unknown[] = [{ role: 'user', content: prompt }]

  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!,
        'anthropic-version': '2026-10-21',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-5-5',
        max_tokens: 16000,
        system,
        messages,
        tools: [{
          type: 'web_search_20250305',
          name: 'web_search',
          max_uses: 8,
          user_location: { type: 'approximate', city: 'Durango', region: 'Colorado', country: 'US', timezone: 'America/Denver' },
        }],
      }),
    })
    if (!res.ok) throw new Error(`Claude API ${res.status}: ${await res.text()}`)
    const msg = await res.json()

    // Long searches can pause mid-turn: send the partial answer back to continue
    if (msg.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: msg.content })
      continue
    }

    // Text blocks, with web search citations appended so the drafting step can cite sources
    type Block = { type: string; text?: string; citations?: { url: string }[] | null }
    return (msg.content as Block[])
      .filter((b) => b.type === 'text')
      .map((b) => b.text + (b.citations?.length ? ` [sources: ${b.citations.map((c) => c.url).join(' ')}]` : ''))
      .join('')
  }
  throw new Error('Research did not finish')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  // A request body can only be read once, and getCaller reads it, so peek at a copy first
  const body = await req.clone().json().catch(() => ({}))
  const track = body.track as Track
  if (!TRACKS.includes(track)) return json({ error: 'track must be client, job or sponsor' }, 400)

  const caller = await getCaller(req)
  if (caller instanceof Response) return caller
  const { supabase, userId, today } = caller

  const [settings, existingLeads, clients, sponsors] = await Promise.all([
    supabase.from('settings').select('about_me, client_icp, job_icp, sponsor_icp').eq('user_id', userId).single(),
    supabase.from('leads').select('name').eq('user_id', userId).eq('track', track),
    supabase.from('clients').select('name').eq('user_id', userId),
    supabase.from('sponsors').select('name').eq('user_id', userId),
  ])
  if (settings.error) return json({ error: settings.error.message }, 500)
  const s = settings.data as Record<string, string | null>
  const learned = await learningsFor(supabase, userId, [`outreach_${track}`])

  const known = [
    ...(existingLeads.data ?? []),
    ...(track === 'client' ? clients.data ?? [] : []),
    ...(track === 'sponsor' ? sponsors.data ?? [] : []),
  ].map((r) => r.name)

  const n = HOW_MANY[track]

  const researchSystem = `You are a sharp, careful research assistant for Ivan Sippy. Today is ${today}.

About Ivan:
${s.about_me || '(no profile)'}

Only report real organizations you confirmed with search. Never guess or construct email addresses: include an email only if it is published. Prefer named contact people when they're published (owner, director, marketing or athlete manager).`

  const researchPrompt = `Find ${n} NEW ${LABEL[track]} prospects for Ivan.

Who he's looking for:
${s[`${track}_icp`] || '(no criteria set)'}

Already in his pipeline, do NOT include: ${known.join(', ') || 'none'}

For each prospect report: the organization name, website, the best contact path (published email, contact form URL, Instagram handle or LinkedIn), a named contact person if published, and 1-2 specific, verifiable reasons it fits.${
    track === 'job' ? ' For jobs: role title, company, hours/pay if listed, and the direct posting URL. Only postings that are open now.' : ''
  }`

  const draftSystem = `You turn research notes into outreach leads for Ivan, with a ready-to-send first message for each.

About Ivan:
${s.about_me || '(no profile)'}

Message rules:
${VOICE[track]} ${learned}

General rules:
- Use ONLY facts from the research notes. Unknown fields are empty strings. Never invent contact names or emails.
- "why" is a private 1-2 sentence note for Ivan on why this is a good fit.${track === 'sponsor' ? ' Flag it in "why" if the brand is big enough that his agent Guillermo (TORRE Consulting) may already be talking to them.' : ''}
- source_urls: the URLs from the notes that back up the lead.
- Voice: direct, plain, conversational, confident without being stiff. No hyphens in prose. No emojis.
- Drop any prospect that's already in this list: ${known.join(', ') || 'none'}`

  try {
    const notes = await research(researchSystem, researchPrompt)
    const { leads } = await claudeJSON<{ leads: Lead[] }>({
      system: draftSystem,
      user: `Research notes:\n\n${notes}`,
      schema: LEADS_SCHEMA,
    })

    // Dedupe again in code; the unique index is the final backstop
    const seen = new Set(known.map((k) => k.toLowerCase().trim()))
    let saved = 0
    for (const l of leads) {
      const key = l.name.toLowerCase().trim()
      if (!key || seen.has(key)) continue
      seen.add(key)
      const { error } = await supabase.from('leads').insert({
        user_id: userId,
        track,
        name: l.name,
        contact_name: l.contact_name || null,
        contact_email: l.contact_email || null,
        contact_channel: l.contact_channel || null,
        url: l.url || null,
        why: l.why || null,
        source_urls: l.source_urls,
        draft_subject: l.draft_subject || null,
        draft_body: l.draft_body || null,
        status: 'drafted',
      })
      if (!error) saved++
      else if (error.code !== '23505') console.error(error) // 23505 = duplicate, skip quietly
    }

    // A review block that the 5:30 scheduler will place in your week
    if (saved > 0) {
      await supabase.from('tasks').insert({
        user_id: userId,
        title: `Outreach: review ${saved} new ${LABEL[track]} leads`,
        area: track === 'sponsor' ? 'racing' : 'work',
        est_minutes: 30,
        due_date: addDays(today, 2),
      })
    }

    return json({ track, found: leads.length, saved })
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 502)
  }
})