-- Shared memory: durable things Life HQ has learned about how Ivan works.
-- Read by _shared/learnings.ts (brief, outreach, planner prompts) and the
-- get_learnings / add_learning / update_learning connector tools.
create table public.learnings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  scope text not null check (scope in ('general', 'planning', 'brief', 'training', 'money',
    'outreach_client', 'outreach_job', 'outreach_sponsor')),
  insight text not null,
  evidence text,
  source text not null default 'manual' check (source in ('manual', 'claude_app', 'weekly_review')),
  status text not null default 'active' check (status in ('proposed', 'active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.learnings enable row level security;

create policy "owner only" on public.learnings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
