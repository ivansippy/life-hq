# Life HQ — project brief for Claude Code

Life HQ is Ivan Sippy's personal all-in-one assistant app. Ivan is an elite XCO/XCC and cyclocross racer in Durango, CO who also runs a freelance web/IT business (Waterfall Digital). The app tracks his **racing life** (training, sponsors, deliverables, trips, money) and his **work life** (tasks, client projects, income, outreach), plans his work around his training, and uses Claude to brief him, plan projects, find leads, and learn how he works over time.

It's also a learning project: Ivan built most of this step by step and wants to understand every change. **Explain what you change and why in plain language as you go**, briefly, concept first.

---

## How to work in this repo

- **Ask before anything destructive**: dropping or altering columns with data, deleting rows, rotating secrets, deleting cron jobs, or force-pushing.
- **Never commit secrets.** `.env.local` and Supabase secrets stay out of git.
- **Run `npm run build` before every push.** Vercel builds production on every push to `main`; type errors fail the deploy.
- Small commits with clear messages. Push to `main` deploys automatically.
- Writing style for any user-facing copy or AI prompts: direct, plain, concise, no hyphens in prose, no emojis.
- **UI:** build screens from `components/ui.tsx` and `lib/styles.ts`, not one-off Tailwind strings. Dark zinc surfaces, white primary buttons, green only for money, progress and done. Sentence case labels (no uppercase tracking), readable dates via `dayMonth()` / `longDate()`, icons from `lucide-react`. Inputs use 16px text on phones so iOS doesn't zoom.

### Owner decisions (don't undo these)

- **No learnings panel UI.** The shared `learnings` memory is managed through Claude (MCP connector), not a screen.
- **Outreach "Open in email" stays a `mailto:` link** (default mail app). A Gmail compose version was tried and rejected.
- **Nothing ever auto-sends email or messages.** AI only drafts; Ivan reviews and sends.
- **Weekly review applies learnings directly** (status `active`), and the Monday brief tells him what changed. He undoes anything wrong via Claude.
- **Training always comes first.** Never schedule work over training or suggest moving rides.
- **Shots are not tasks, and filming never uses work hours.**
- **No auto publishing to Instagram.** The app plans, reminds and drafts captions; Ivan posts.
- **Nothing is scheduled until I approve the month.** A drafted content plan holds `idea` posts with no tasks or shots until it is approved.

---

## Stack

- **Frontend:** Vite + React 19 + TypeScript, Tailwind CSS v4 (`@import "tailwindcss"`, no config file), React Router v7 (import from `react-router`). Node 20.
- **Backend:** Supabase (Postgres, Auth, Edge Functions on Deno, pg_cron, pg_net, Vault, OAuth 2.1 server).
- **Hosting:** Vercel (auto-deploy from `main`, SPA rewrite in `vercel.json`).
- **AI:** Claude API from Edge Functions. Model `claude-sonnet-5-5`, header `anthropic-version: 2026-10-21`, structured output via `output_config.format` with `type: "json_schema"`, web search tool `web_search_20250305`.
- **Training data:** intervals.icu API (personal key, Basic auth with username `API_KEY`).
- **Lint/format:** ESLint (Vite default) + Prettier (`semi: false`, `singleQuote: true`).

Supabase project ref: `wbxcrfdrslbpvufpzzvf`

---

## Repo layout

```
scripts/
  check-import-case.mjs    runs first in `npm run build`: fails if an import's capitalization
                           doesn't match the file on disk (macOS ignores case, Vercel doesn't)
src/
  main.tsx                 ErrorBoundary around <App/>
  App.tsx                  auth gate (session → routes, else <Login/>), routes
  Login.tsx                email + password login, magic link fallback
  lib/
    supabase.ts            client (fails fast if env vars missing)
    format.ts              money(), localDate()
    dates.ts               monthRange(), addDays(), daysBetween(), shortDate()
    clients.ts             client + interaction types, status labels
    crm.ts                 services/deals/retainers types, stage labels, loadServices(), loadMonthlyTarget(), loadPipelineSummary()
    styles.ts              shared class names: cx(), surface, buttonClass(), fieldClass, badgeClass(), label()
    useToday.ts            live local date hook (visibilitychange + 60s tick)
  pages/
    Today.tsx              brief, Film today card, workout, money, next trip, deliverables, Plan my week, tasks
    Work.tsx               business hub: CRM stats (MRR, open pipeline, won this month, target), tabs via ?tab=: Projects, Clients, Pipeline, Invoices
    ClientDetail.tsx       /clients/:id: contact, lifetime revenue, projects, timeline (+ source lead)
    Outreach.tsx           lead pipeline by track (client / job / sponsor)
    Money.tsx              month income/expenses vs target
    Sponsors.tsx           tabs via ?tab=: Sponsors (sponsors + deliverables), Content (ContentPlanner: month plan, Approve, posts, Plan shots)
    Trips.tsx              trips + linked expenses + budget
    Calendar.tsx           week view: tasks, shots (no hours), lead outreach, per-day hours, add/edit, live refresh
    Settings.tsx           About Me, work hours, password
    OAuthConsent.tsx       OAuth consent screen for the Claude connector (route outside Layout)
  components/
    Layout.tsx             header nav + mobile bottom tabs, ErrorBoundary around <Outlet/>
    Crash.tsx              error fallback
    ui.tsx                 shared building blocks: Button, IconButton, Input, Select, Textarea, Field, Badge,
                           Checkbox (large option), Segmented, PageHeader, SectionTitle, Progress, AddButton, Muted, ErrorText
    Card.tsx               reusable card shell (title, optional link or action, children)
    WorkoutCard, MoneyCard, NextTripCard, DeliverablesCard, BriefCard, InboxCard, PlanButton
    ProjectCard, PlanWithClaude, SponsorCard, TripCard, LeadCard
supabase/
  config.jsonc             Supabase CLI config (see warning below)
  migrations/              schema changes as SQL files (from 2026-12-17 on; no baseline of older tables yet).
                           Applied by hand (SQL Editor or `db query --remote -f`), not `db push`, until a baseline exists.
  functions/
    _shared/http.ts        cors headers, json() helper
    _shared/auth.ts        getCaller(): cron (x-cron-secret → service role) or app (user JWT)
    _shared/claude.ts      claudeJSON(): structured-output call to Claude
    _shared/intervals.ts   trainingByDay(), trainingSnapshot()
    _shared/scheduler.ts   pure EDF scheduler: buildSchedule(), addDays(), isWeekend(); honors tasks.not_before (tests: scheduler_test.ts)
    _shared/content.ts     pure content rules: allowed() per day context and training load, placeShots(), shapeMonth(), cleanShots() (tests: content_test.ts)
    _shared/learnings.ts   learningsFor(): active learnings by scope for prompts
    todays-workout/        workout + fitness/fatigue/form/eFTP for a date
    plan-project/          Claude breaks a project description into tasks (uses 'planning' learnings)
    plan-schedule/         places open estimated tasks on days (app + cron)
    daily-brief/           Claude morning brief, saved to `briefs` (app + cron); `content` line, next month's plan reminder from the 28th
    outreach-research/     web search research → drafted leads per track (app + cron)
    content-plan/          {mode}: month drafts next month's plan + idea posts; week writes and places shots for
                           approved posts (next 14 days) plus everyday clips (next 7); roll moves missed shots (app + cron)
    life-hq/               remote MCP server for Claude (OAuth), tools in tools.ts + crm_tools.ts
```

---

## Database (all tables have RLS "owner only" on `user_id`, default `auth.uid()`)

Schema changes so far were applied **by hand in the SQL Editor**, so there are no migration files yet (see backlog). Check the live DB read-only with `npx supabase db query --remote --read-only "<sql>"`.

| Table | Purpose / key columns |
|---|---|
| `settings` | one row per user: `about_me`, `weekday_minutes` (240), `weekend_minutes` (120), `monthly_target` (4000), `client_icp`, `job_icp`, `sponsor_icp` |
| `tasks` | `title`, `area` (racing/work), `project_id`, `deliverable_id` (unique, cascade), `post_id` (cascade) + `post_step` (edit/post, unique per post), `not_before` (scheduler won't place earlier), `invoice_id` / `deal_id` (chase tasks from crm_daily, cascade; closed by the invoice/deal triggers), `scheduled_for`, `due_date`, `est_minutes`, `done`, `pinned`, `at_risk` |
| `clients` | `name`, `status` (prospect/active/past), `contact_name`, `email`, `phone`, `industry`, `source_lead_id` (unique, set null), `notes`, `updated_at`. Convert a lead with `rpc('convert_lead_to_client')` (security invoker, idempotent, marks the lead won, links by name if a client already exists). |
| `interactions` | client timeline: exactly one of `client_id` / `lead_id` (cascade), `type` (email/call/meeting/note), `date`, `summary`. A client page shows its own entries plus its source lead's. |
| `services` | catalog: `name`, `kind` (one_time/recurring/hourly), `price`, `price_is_from` ("$1,500+"), `follow_on_service_id` (retainer offered when a project for this service is done), `active`, `sort`. Seeded in the phase 2 migration. |
| `deals` | `client_id` and/or `lead_id` (at least one; converting the lead fills client_id), `service_id`, `project_id`, `value`, `stage` (snapshot_sent/call/proposal/won/lost), `expected_close`, `closed_on` (trigger `deal_stage_dates` stamps the Denver date on won/lost, clears it if reopened). |
| `retainers` | `client_id` (cascade), `service_id`, `monthly_amount`, `start_date`, `status` (active/paused/cancelled), `next_bill_date`. MRR = sum of active `monthly_amount`. |
| `invoices` | `number` (WD-0001, set by trigger `invoice_before`), `client_id` (cascade), `project_id` / `retainer_id` (set null), `amount`, `issued_on`, `due_date`, `status` (draft/sent/paid/overdue; a sent invoice past due flips to overdue in the trigger and in crm_daily), `sent_on`, `paid_on`, `account`, `income_id`, `memo`. Trigger `invoice_paid`: paid inserts one client income row and stores its id; leaving paid deletes that row; edits to a paid invoice update it. Nothing emails clients: "Open in email" is a mailto draft. |
| `projects` | `service_id` (set null), `client_id` (nullable, set null: deleting a client keeps its projects), `name`, `deadline`, `quoted_amount`, `status` (active/done/paused) |
| `sponsors` | `name`, `support_type` (cash/product/both), `cash_value`, `product_value`, `contract_end`, `content_brief` (what the sponsor wants in content; filled by Claude from contracts and emails) |
| `deliverables` | `sponsor_id` (cascade), `type` (post/story/video/appearance/report), `due_date`, `status` (todo/drafted/done), `notes` |
| `content_plans` | one per month: `month` (day 1, unique), `direction`, `formats` jsonb, `rules` text[], `status` (draft/approved/archived), `review` |
| `posts` | content planner posts: `plan_id`, `sponsor_id` (from the deliverable), `deliverable_id` (unique; post/story/video only, `post_on` ≤ its due date), `title`, `kind` (reel/carousel/photo/story), `format`, `hook`, `concept`, `ending`, `caption`, `film_by` < `post_on`, `status` (idea/planned/filmed/edited/posted/skipped), `hold_reason`, `at_risk`, `posted_on`, `url`, views/likes/comments/shares/saves, `avg_watch_seconds`. `platform` defaults to instagram; `scheduled_at` is unused. |
| `shots` | `post_id` (cascade; null = everyday clip), `description`, `tip`, `context` (home/training/work/travel/race/outdoors/any), `shoot_from`, `shoot_by`, `scheduled_for`, `sort`, `pinned` (planner won't move it), `status` (todo/captured/skipped), `captured_at`. Not tasks: no minutes, never in work hours. |
| `income` | `source_type` (sponsor/client/job/other), `sponsor_id`, `client_id`, `amount`, `received_on`, `account` (racing/personal, null on older rows); check keeps FKs consistent with type |
| `expenses` | `trip_id` (set null), `memo` (not null), `category`, `amount`, `spent_on`, `account` (racing/personal) |
| `account_balances` | balance checkpoints: `account` (racing/personal), `balance`, `note`, `created_at`. Current balance = latest checkpoint + income − expenses for that account with `created_at` after it (`lib/accounts.ts`, `get_money`). Adjusting inserts a new row; history is kept. |
| `trips` | `name`, `destination`, `start_date`, `end_date`, `budget`, `notes` |
| `day_hours` | per-day work hours that override the settings defaults: `date` (unique per user), `minutes`, `note`. Set on the Calendar, read by plan-schedule (training cuts still apply). In the `supabase_realtime` publication with `tasks` and `leads`. |
| `briefs` | `brief_date`, `content` jsonb; unique (user_id, brief_date) |
| `inbox_items` | important emails posted by the "Life HQ inbox sweep" scheduled Claude task (5:47am, 12:47pm Denver): `gmail_thread_id` (unique per user), sender, `subject`, `received_at`, `summary`, `why`, `priority` (high/normal), `category`, `draft_body`, `draft_url`, `thread_url`, `needs_decision`, `status` (open/done/dismissed). Shown by InboxCard on Today. |
| `learnings` | shared memory (live since 2026-12-17, no seed rows yet): `scope` (general/planning/brief/training/money/content/outreach_client/outreach_job/outreach_sponsor), `insight`, `evidence`, `source` (manual/claude_app/weekly_review), `status` (proposed/active/archived), `updated_at` |
| `leads` | `track` (client/job/sponsor), `name`, contact fields, `url`, `why`, `source_urls` text[], `draft_subject/body`, `status` (new/drafted/sent/replied/won/passed), `follow_up_on`; unique index (user_id, track, lower(name)) |

**Planned, not yet in the live DB (as of 2026-12-17):**
- `tasks.actual_minutes`, `tasks.completed_at` + `task_completion` trigger.
- `leads.ai_subject`, `leads.ai_body` (original AI draft).
- `briefs.rating` (-1/1), `briefs.feedback`.

**Triggers (live)**
- `deliverable_created` (after insert on deliverables): creates a matching task (est by type; appearances pinned to due date).
- `deliverable_updated` (after update on deliverables): syncs due date and done to the task (due date only when the task isn't owned by a post).
- Content planner (`20261223120000_content_planner.sql`): `post_before` validates and fills a post; `post_tasks` makes or updates the Edit (due post_on - 1, not_before film_by) and Post (pinned to post_on) tasks for planned posts, adopting the deliverable's task as the post step, and removes or hands back tasks when a post is held, skipped or an idea; `post_delete` hands the deliverable task back; `task_to_post` moves the post to edited/posted when its tasks are done (and back); `shot_to_post` marks a post filmed when all its shots are captured (edit not_before = today) and back.
- `task_updated` (after update of done on tasks): syncs done back to the deliverable. `is distinct from` guards prevent loops.

---

## Edge Functions, secrets, schedules

**All functions run with gateway JWT verification off** (`--no-verify-jwt`). Functions called by cron or doing their own auth need it, or cron/MCP calls 401. `plan-project` and `todays-workout` check the user themselves with `auth.getUser()`, so they are deployed the same way. Always pass the flag:

```
npx supabase functions deploy <name> --no-verify-jwt
```

The CLI asks for confirmation before deploying to production; in agent runs, ask Ivan, then re-run with `--yes`.

**Function secrets** (names only): `ANTHROPIC_API_KEY`, `INTERVALS_API_KEY`, `INTERVALS_ATHLETE_ID`, `OWNER_USER_ID`, `CRON_SECRET`. `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` are provided automatically.

**Vault secrets:** `project_url`, `cron_secret` (cron jobs read these).

**Vercel env:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (baked in at build time; redeploy after changes).

**pg_cron jobs** (UTC; Denver is UTC-7 in winter, UTC-6 in summer):

| Job | Schedule | Calls |
|---|---|---|
| `outreach-client` | `0 11 * * 1,4` | outreach-research `{track:"client"}` |
| `outreach-job` | `5 11 * * 1,4` | outreach-research `{track:"job"}` |
| `outreach-sponsor` | `10 11 * * 1,4` | outreach-research `{track:"sponsor"}` |
| `crm-daily` | `20 11 * * *` | SQL `public.crm_daily()` (security definer, not callable by users): retainer draft invoices (due +14 days, next_bill_date +1 month), sent past due → overdue, 15 min chase tasks for overdue invoices and open deals past expected close. Runs before morning-plan so the tasks get scheduled. |
| `morning-plan` | `30 11 * * *` | plan-schedule |
| `morning-brief` | `40 11 * * *` | daily-brief |
| `content-month` | `0 10 24 * *` | content-plan `{mode:"month"}` (draft only) |
| `content-week` | `0 1 * * 1` | content-plan `{mode:"week"}` (Sunday evening Denver) |
| `content-roll` | `15 11 * * *` | content-plan `{mode:"roll"}` |
| `weekly-review` | `0 3 * * 1` | weekly-review (Sunday 8pm Denver). **Planned: job, function and code don't exist yet.** |

Cron calls send header `x-cron-secret`; `getCaller()` then uses the service role key, which **bypasses RLS**, so every query on that path must filter `.eq('user_id', userId)`.

**MCP connector (`life-hq`)**: Supabase OAuth 2.1 server is on (authorization path `/oauth/consent`, dynamic client registration on). Claude is registered manually as a public client with redirect `https://claude.ai/api/mcp/auth_callback`. Tools: `get_profile`, `get_today`, `list_tasks`, `list_projects`, `list_sponsors`, `get_money`, `list_trips`, `update_profile`, `create_project`, `add_tasks`, `update_task`, `add_deliverable`, `log_income`, `log_expense`, `set_account_balance`, `replan_schedule`, `get_day_hours`, `set_day_hours`, `list_leads`, `update_lead`, `get_learnings`, `add_learning`, `update_learning`, `list_inbox_items`, `save_inbox_items`, `resolve_inbox_items`, and the CRM tools in `crm_tools.ts`: `list_clients`, `get_client`, `log_interaction`, `convert_lead_to_client`, `list_deals`, `create_deal`, `update_deal`, `list_retainers`, `get_pipeline_summary`, `list_invoices`, `create_invoice` (draft only), `mark_invoice_paid` (income via trigger), and the content tools in `content_tools.ts`: `get_content_plan`, `save_content_plan` (approving plans the week's shots), `plan_content`, `save_posts`, `update_post`, `list_shots`, `update_shot`, `get_content_review`, `add_sponsor`, `update_sponsor`. `get_today` also returns `shots_to_film`, `posts_today`, `at_risk_posts`. No delete tools on purpose. **The inbox sweep scheduled task calls the three inbox tools by exact name and field names: never rename them.**

---

## Conventions and gotchas

- **Filename case:** imports must match filenames exactly, capitals included. macOS forgives mismatches, Vercel's Linux build doesn't. `scripts/check-import-case.mjs` enforces this in `npm run build`.
- **Dates:** store and pass `YYYY-MM-DD` local dates. Use `toLocaleDateString('en-CA')` (via `localDate()`), never `toISOString()` for "today". Parse date-only strings with `date + 'T00:00'` so they're local, not UTC. On the server, cron "today" is `toLocaleDateString('en-CA', { timeZone: 'America/Denver' })`.
- **Money** comes back from `numeric` columns possibly as strings: always `Number(x)` at the boundary.
- **Derived values** (totals, percentages) are computed from fetched rows, never stored in separate state.
- **Supabase updates need a filter** (safe-update is on): always `.eq(...)`.
- **Request bodies are read once.** If a function needs the body before `getCaller()`, use `req.clone().json()`.
- **Untyped embedded relations** need `as unknown as T` casts today. Generated types would fix this (backlog).
- **`supabase/config.jsonc` is the real Supabase config, but do NOT run `supabase config push`.** It would overwrite live Auth settings from local defaults (e.g. re-enable public signups, which are deliberately OFF). Change Auth/OAuth settings in the dashboard.
- Public signups are disabled; one user only. `shouldCreateUser: false` on OTP login too.
- Prompts are specs: every AI feature has a system prompt with explicit rules. Keep "never invent tasks/contacts/facts" rules intact.
- No Deno installed, but `npx -y deno@2 check index.ts` (run inside a function folder) type-checks Edge Function code. Do it before deploying; all functions pass as of 2026-12-17.

---

## Current status (checked 2026-12-17)

**Done and working:** auth + RLS, Today page, workout card, routing/layout, Money, Sponsors, Trips, Vercel deploy, password login, error boundaries, live date hook, Today dashboard cards, deliverable→task triggers, Work page, Plan with Claude, scheduler + Plan my week, morning auto-plan cron, morning brief + cron, Life HQ MCP connector, outreach backend + Outreach page, `list_leads` / `update_lead` MCP tools, outreach queue in the daily brief, learnings code wired into daily-brief, outreach-research and plan-project.

**Vercel failures on Dec 17 morning** were filename case mismatches (`useToday`, `BreifCard`), fixed in `f1a3c7f` and `1f65113`.

**Not built yet:**
1. Seed rows for `learnings` (table is live and empty).
2. Learning loop signals: `tasks.actual_minutes` / `completed_at` + `task_completion` trigger; time chips on Today; `leads.ai_subject/ai_body` saved by outreach-research; brief rating/feedback UI and `briefs.rating/feedback` columns; daily-brief upsert resets rating.
3. `weekly-review` function + cron job; daily-brief reads `learned_this_week`.

---

## Backlog, in priority order

1. **Put the schema under version control.** `npx supabase db pull` to create a baseline migration from the live DB, commit it, and use migrations for all future schema changes (start with the `learnings` table). Confirm with Ivan before running anything that writes to the live DB.
2. **Build the "not built yet" list above**, via migrations.
3. ~~**Lint clean.**~~ Done 2026-12-21: `npx eslint .` reports nothing. Pages load data as `fetchData().then(apply)` (fetch returns data, apply sets state) to satisfy `set-state-in-effect`; keep that pattern. The one remaining `any` is the `Row` type in `life-hq/crm_tools.ts`, to go with generated types (item 4).
4. **Generated types.** `npx supabase gen types typescript --project-id wbxcrfdrslbpvufpzzvf > src/lib/database.types.ts`, type the Supabase client, and remove `as unknown as` casts.
5. **Small cleanups:** add the time chips to ProjectCard completions too. (Monthly target now comes from `settings.monthly_target`, editable in Settings.)
6. ~~**Tests for the pure scheduler.**~~ Done 2026-12-23: `_shared/scheduler_test.ts` and `content_test.ts`, run with `npx -y deno@2 test` in `_shared`.
7. **TrainingPeaks gap.** Coach Rotem's planned workouts live in TrainingPeaks, which has no personal API. Find out if Ivan has TrainingPeaks Premium Calendar Sync into intervals.icu; otherwise propose options. Don't use cookie-scraping tools.
8. **Custom SMTP (optional).** Free-tier Supabase can't edit email templates without custom SMTP. Resend on waterfalldigital.co would unlock templates and remove the auth email rate limit.
9. **In-app chat agent (later).** A chat box in Life HQ where Claude uses tools over the user's data, reusing the MCP tool logic.

---

## Security notes

- Keep the service-role path scoped by `user_id`. Keep OAuth consent route outside the auth Layout.
- Never log full secrets or tokens.

## Definition of done for any change

`npm run build` passes, ESLint is clean, the Vercel deploy succeeds, any changed Edge Function is redeployed with `--no-verify-jwt`, and Ivan gets a short plain-language summary of what changed and why.
