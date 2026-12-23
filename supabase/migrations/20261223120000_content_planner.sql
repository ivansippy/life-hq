-- Content planner, phase 1: monthly plans, posts, shots, and the tasks that edit and publish a post.
-- Shots are not tasks: filming depends on where Ivan is, not on desk time, so only editing
-- and posting go through the work scheduler. Nothing here publishes anything anywhere.
-- Only adds things. The posts table was empty when this was written; its status values are remapped.

-- Monthly direction ---------------------------------------------------------

create table public.content_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  month date not null check (extract(day from month) = 1),
  direction text,
  formats jsonb not null default '[]'::jsonb check (jsonb_typeof(formats) = 'array'),
  rules text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'approved', 'archived')),
  review text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, month)
);

alter table public.content_plans enable row level security;
create policy "owner only" on public.content_plans
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Sponsors: content directions gathered from contracts and emails (kept only in the database)

alter table public.sponsors add column content_brief text;

-- Posts: extend the existing table ------------------------------------------

alter table public.posts drop constraint posts_status_check;
update public.posts set status = 'planned' where status = 'scheduled';
alter table public.posts
  add constraint posts_status_check
    check (status in ('idea', 'planned', 'filmed', 'edited', 'posted', 'skipped')),
  alter column platform set default 'instagram',
  add column plan_id uuid references public.content_plans (id) on delete set null,
  add column sponsor_id uuid references public.sponsors (id) on delete set null,
  add column title text,
  add column kind text check (kind in ('reel', 'carousel', 'photo', 'story')),
  add column format text,
  add column hook text,
  add column concept text,
  add column ending text,
  add column film_by date,
  add column post_on date,
  add column hold_reason text,
  add column posted_on date,
  add column url text,
  add column views integer check (views >= 0),
  add column likes integer check (likes >= 0),
  add column comments integer check (comments >= 0),
  add column shares integer check (shares >= 0),
  add column saves integer check (saves >= 0),
  add column avg_watch_seconds numeric(8, 2) check (avg_watch_seconds >= 0),
  add column at_risk boolean not null default false,
  add column updated_at timestamptz not null default now(),
  add constraint posts_film_before_post check (film_by is null or post_on is null or film_by < post_on);

create index posts_plan on public.posts (plan_id);
create index posts_dates on public.posts (user_id, post_on);
-- One post per sponsor deliverable
create unique index posts_one_per_deliverable on public.posts (deliverable_id) where deliverable_id is not null;

-- Shots: what to film, placed on days by the content planner ---------------

create table public.shots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  post_id uuid references public.posts (id) on delete cascade, -- null: an everyday clip for Stories
  description text not null,
  tip text,
  context text not null default 'any'
    check (context in ('home', 'training', 'work', 'travel', 'race', 'outdoors', 'any')),
  shoot_from date,
  shoot_by date,
  scheduled_for date,
  sort integer not null default 0,
  pinned boolean not null default false,
  status text not null default 'todo' check (status in ('todo', 'captured', 'skipped')),
  captured_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (shoot_from is null or shoot_by is null or shoot_from <= shoot_by),
  check (scheduled_for is null or shoot_by is null or scheduled_for <= shoot_by),
  check (scheduled_for is null or shoot_from is null or scheduled_for >= shoot_from)
);

create index shots_day on public.shots (user_id, scheduled_for);
create index shots_post on public.shots (post_id);

alter table public.shots enable row level security;
create policy "owner only" on public.shots
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Tasks: edit and post steps, and a floor for the scheduler -----------------

alter table public.tasks
  add column post_id uuid references public.posts (id) on delete cascade,
  add column post_step text check (post_step in ('edit', 'post')),
  add column not_before date,
  add constraint tasks_post_step_pair check ((post_id is null) = (post_step is null));

create unique index tasks_one_per_post_step on public.tasks (post_id, post_step) where post_id is not null;

-- Learnings: a scope for content
alter table public.learnings drop constraint learnings_scope_check;
alter table public.learnings add constraint learnings_scope_check check (scope in (
  'general', 'planning', 'brief', 'training', 'money',
  'outreach_client', 'outreach_job', 'outreach_sponsor', 'content'));

-- Live updates for the Today card and Calendar
alter publication supabase_realtime add table public.posts, public.shots;

-- Helpers ------------------------------------------------------------------

create or replace function public.touch_updated_at() returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger content_plans_touch before update on public.content_plans
  for each row execute function public.touch_updated_at();
create trigger shots_touch before update on public.shots
  for each row execute function public.touch_updated_at();

-- Give a deliverable's task back to the deliverable, as deliverable_to_task first made it.
create or replace function public.detach_deliverable_task(p_post uuid, p_deliverable uuid) returns void
language plpgsql
set search_path = public
as $$
begin
  update tasks t
  set post_id = null,
      post_step = null,
      not_before = null,
      title = s.name || ': ' || d.type,
      est_minutes = case d.type when 'story' then 15 when 'post' then 45
                                when 'report' then 60 when 'video' then 180 end,
      due_date = d.due_date,
      pinned = d.type = 'appearance',
      scheduled_for = case when d.type = 'appearance' then d.due_date end
  from deliverables d
  join sponsors s on s.id = d.sponsor_id
  where d.id = p_deliverable
    and t.deliverable_id = d.id
    and t.post_id = p_post
    and not t.done;
end $$;

-- Posts: validate before saving --------------------------------------------

create or replace function public.post_before() returns trigger
language plpgsql
set search_path = public
as $$
declare
  d deliverables%rowtype;
begin
  new.updated_at := now();
  new.hold_reason := nullif(btrim(new.hold_reason), '');

  if new.deliverable_id is not null
     and (tg_op = 'INSERT' or new.deliverable_id is distinct from old.deliverable_id
          or new.post_on is distinct from old.post_on) then
    select * into d from deliverables where id = new.deliverable_id;
    if d.user_id is distinct from new.user_id then
      raise exception 'Deliverable not found';
    end if;
    if d.type not in ('post', 'story', 'video') then
      raise exception 'Only post, story and video deliverables can link to a post';
    end if;
    if d.due_date is not null and new.post_on is not null and new.post_on > d.due_date then
      raise exception 'post_on must be on or before the deliverable due date (%)', d.due_date;
    end if;
    new.sponsor_id := coalesce(new.sponsor_id, d.sponsor_id);
  end if;

  if new.status = 'posted' then
    new.posted_on := coalesce(new.posted_on, (now() at time zone 'America/Denver')::date);
    new.at_risk := false;
  elsif tg_op = 'UPDATE' and old.status = 'posted' then
    new.posted_on := null;
  end if;
  if new.status in ('idea', 'skipped') or new.hold_reason is not null then
    new.at_risk := false;
  end if;
  return new;
end $$;

create trigger posts_before before insert or update on public.posts
  for each row execute function public.post_before();

-- Posts: keep the edit and post tasks in step ------------------------------

create or replace function public.post_tasks() returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_title text := coalesce(nullif(btrim(new.title), ''), 'Untitled post');
  v_active boolean := new.status in ('planned', 'filmed', 'edited')
                      and new.post_on is not null and new.hold_reason is null;
  v_keep boolean := v_active or new.status = 'posted';
  v_edit_min integer := case when new.kind = 'reel' then 45 else 20 end;
  v_dtask uuid;
begin
  -- Deliverable unlinked or changed: give the old one its task back
  if tg_op = 'UPDATE' and old.deliverable_id is not null
     and old.deliverable_id is distinct from new.deliverable_id then
    perform detach_deliverable_task(new.id, old.deliverable_id);
  end if;

  if not v_keep then
    -- On hold, skipped, back to idea, or no post date: remove open steps.
    -- A deliverable's task is never deleted, only handed back.
    if new.deliverable_id is not null then
      perform detach_deliverable_task(new.id, new.deliverable_id);
    end if;
    delete from tasks where post_id = new.id and not done and deliverable_id is null;
    return null;
  end if;

  -- Edit step
  if v_active then
    update tasks
    set title = 'Edit: ' || v_title,
        est_minutes = v_edit_min,
        due_date = new.post_on - 1,
        not_before = case
          when tg_op = 'INSERT' or new.film_by is distinct from old.film_by
            then case when new.status = 'planned' then new.film_by else least(not_before, new.film_by) end
          else not_before end,
        scheduled_for = case when scheduled_for >= new.post_on then null else scheduled_for end
    -- Only a change to done fires anything on tasks, so this update can't loop
    where post_id = new.id and post_step = 'edit' and not done;

    if not exists (select 1 from tasks where post_id = new.id and post_step = 'edit') then
      insert into tasks (user_id, title, area, est_minutes, due_date, not_before, post_id, post_step)
      values (new.user_id, 'Edit: ' || v_title, 'racing', v_edit_min, new.post_on - 1,
              case when new.status = 'planned' then new.film_by end, new.id, 'edit');
    end if;
  end if;

  -- Post step: adopt the deliverable's task if there is one, so there is never a duplicate
  if v_active and new.deliverable_id is not null then
    select id into v_dtask from tasks where deliverable_id = new.deliverable_id;
    if v_dtask is not null then
      delete from tasks
      where post_id = new.id and post_step = 'post' and id <> v_dtask and not done and deliverable_id is null;
      update tasks
      set post_id = new.id, post_step = 'post', title = 'Post: ' || v_title, est_minutes = 10,
          pinned = true, scheduled_for = new.post_on, due_date = new.post_on, not_before = null
      where id = v_dtask and not done
        and (post_id, post_step, title, est_minutes, pinned, scheduled_for, due_date)
            is distinct from (new.id, 'post', 'Post: ' || v_title, 10, true, new.post_on, new.post_on);
    end if;
  end if;

  if v_active then
    update tasks
    set title = 'Post: ' || v_title, est_minutes = 10, pinned = true,
        scheduled_for = new.post_on, due_date = new.post_on
    where post_id = new.id and post_step = 'post' and not done
      and (title, est_minutes, pinned, scheduled_for, due_date)
          is distinct from ('Post: ' || v_title, 10, true, new.post_on, new.post_on);

    if not exists (select 1 from tasks where post_id = new.id and post_step = 'post') then
      insert into tasks (user_id, title, area, est_minutes, due_date, scheduled_for, pinned,
                         post_id, post_step, deliverable_id)
      values (new.user_id, 'Post: ' || v_title, 'racing', 10, new.post_on, new.post_on, true,
              new.id, 'post',
              -- the deliverable's own task was removed: this one completes the deliverable
              case when new.deliverable_id is not null
                    and not exists (select 1 from tasks where deliverable_id = new.deliverable_id)
                   then new.deliverable_id end);
    end if;
  end if;

  -- Status drives the done flags (the reverse of task_to_post below; guarded so they can't loop)
  update tasks
  set done = case post_step when 'edit' then new.status in ('edited', 'posted')
                            else new.status = 'posted' end
  where post_id = new.id
    and done is distinct from case post_step when 'edit' then new.status in ('edited', 'posted')
                                             else new.status = 'posted' end;

  return null;
end $$;

create trigger posts_tasks after insert or update on public.posts
  for each row execute function public.post_tasks();

-- Deleting a post hands its deliverable task back instead of deleting it with the post
create or replace function public.post_delete() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.deliverable_id is not null then
    perform detach_deliverable_task(old.id, old.deliverable_id);
  end if;
  return old;
end $$;

create trigger posts_delete before delete on public.posts
  for each row execute function public.post_delete();

-- Tasks: finishing a step moves the post along -------------------------------

create or replace function public.task_to_post() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.post_id is null or new.done is not distinct from old.done then
    return null;
  end if;

  if new.post_step = 'edit' then
    if new.done then
      update posts set status = 'edited' where id = new.post_id and status in ('planned', 'filmed');
    else
      update posts set status = 'filmed' where id = new.post_id and status = 'edited';
    end if;
  elsif new.post_step = 'post' then
    if new.done then
      update posts set status = 'posted' where id = new.post_id and status <> 'posted';
    else
      update posts set status = 'edited' where id = new.post_id and status = 'posted';
    end if;
  end if;
  return null;
end $$;

create trigger task_post_step after update of done on public.tasks
  for each row execute function public.task_to_post();

-- A deliverable's due date no longer overrides a task that a post now owns
create or replace function public.deliverable_sync() returns trigger
language plpgsql
as $$
begin
  update tasks
  set due_date = case when post_id is null then new.due_date else due_date end,
      done = (new.status = 'done')
  where deliverable_id = new.id
    and ((post_id is null and due_date is distinct from new.due_date)
         or done is distinct from (new.status = 'done'));
  return new;
end $$;

-- Shots: all captured means the post is filmed and editing can start today ---

create or replace function public.shot_before() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'captured' then
    new.captured_at := coalesce(new.captured_at, now());
  else
    new.captured_at := null;
  end if;
  return new;
end $$;

create trigger shots_before before insert or update on public.shots
  for each row execute function public.shot_before();

create or replace function public.shot_to_post() returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_post uuid := coalesce(new.post_id, old.post_id);
  v_today date := (now() at time zone 'America/Denver')::date;
  v_done boolean;
begin
  if v_post is null then
    return null;
  end if;

  select count(*) filter (where status = 'captured') > 0
         and count(*) filter (where status = 'todo') = 0
    into v_done
    from shots where post_id = v_post;

  if v_done then
    update posts set status = 'filmed' where id = v_post and status = 'planned';
    update tasks set not_before = v_today
    where post_id = v_post and post_step = 'edit' and not done
      and not_before is distinct from v_today and (not_before is null or not_before > v_today);
  else
    -- A shot went back to todo: the post isn't filmed after all
    update posts set status = 'planned' where id = v_post and status = 'filmed';
    update tasks t set not_before = p.film_by
    from posts p
    where p.id = v_post and t.post_id = v_post and t.post_step = 'edit' and not t.done
      and p.status = 'planned' and t.not_before is distinct from p.film_by;
  end if;
  return null;
end $$;

create trigger shots_to_post after insert or update of status, post_id or delete on public.shots
  for each row execute function public.shot_to_post();
