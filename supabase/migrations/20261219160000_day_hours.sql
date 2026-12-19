-- Per-day work hours that override the weekday/weekend defaults in settings,
-- e.g. a travel Monday with 30 minutes, or a Sunday with a full day free.
-- Set from the Calendar page; read by plan-schedule.
create table public.day_hours (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  date date not null,
  minutes integer not null check (minutes between 0 and 1440),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, date)
);

alter table public.day_hours enable row level security;

create policy "owner only" on public.day_hours
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Let the Calendar hear changes live. Realtime still applies RLS,
-- so the app only ever receives its own rows.
alter publication supabase_realtime add table public.tasks, public.leads, public.day_hours;
