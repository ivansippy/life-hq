-- Content planner schedule (UTC; Denver is UTC-7 in winter, UTC-6 in summer).
-- Same pattern as the other jobs: the function URL and cron secret come from Vault.
--   content-month  24th, 3-4am Denver: draft next month (draft only, nothing scheduled until approved)
--   content-week   Monday 01:00 UTC = Sunday evening Denver: shots for the next 14 days
--   content-roll   daily 11:15 UTC, before crm-daily (11:20) and morning-plan (11:30): move missed shots

select cron.schedule('content-month', '0 10 24 * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/content-plan',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{"mode":"month"}'::jsonb, timeout_milliseconds := 150000);
$$);

select cron.schedule('content-week', '0 1 * * 1', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/content-plan',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{"mode":"week"}'::jsonb, timeout_milliseconds := 150000);
$$);

select cron.schedule('content-roll', '15 11 * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/content-plan',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{"mode":"roll"}'::jsonb, timeout_milliseconds := 60000);
$$);
