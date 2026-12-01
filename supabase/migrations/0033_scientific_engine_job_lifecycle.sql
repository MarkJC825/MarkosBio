-- 0033: durable lifecycle metadata and a tenant-safe worker claim queue.
-- External compute remains separately deployed; these records do not imply an engine is live.

alter table public.scientific_engine_jobs
  add column if not exists attempt_count integer not null default 0 check (attempt_count >= 0),
  add column if not exists max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  add column if not exists priority integer not null default 100,
  add column if not exists available_at timestamptz not null default now(),
  add column if not exists lease_owner text,
  add column if not exists lease_expires_at timestamptz,
  add column if not exists heartbeat_at timestamptz,
  add column if not exists idempotency_key text,
  add column if not exists progress_percent smallint check (progress_percent between 0 and 100),
  add column if not exists progress_message text;

create unique index if not exists scientific_engine_jobs_idempotency_idx
  on public.scientific_engine_jobs(organisation_id, engine_key, idempotency_key)
  where idempotency_key is not null;
create index if not exists scientific_engine_jobs_claim_idx
  on public.scientific_engine_jobs(priority desc, available_at, created_at)
  where status = 'queued';
create index if not exists scientific_engine_jobs_lease_idx
  on public.scientific_engine_jobs(lease_expires_at)
  where status = 'running';

create table if not exists public.scientific_engine_job_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  job_id uuid not null,
  event_type text not null check (event_type in (
    'created','submitted','started','heartbeat','progress','retried',
    'succeeded','failed','cancelled','review_required','lease_expired'
  )),
  from_status text,
  to_status text,
  details jsonb not null default '{}'::jsonb,
  actor_id uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default now(),
  foreign key (job_id, organisation_id)
    references public.scientific_engine_jobs(id, organisation_id) on delete cascade
);
create index if not exists scientific_engine_job_events_job_time_idx
  on public.scientific_engine_job_events(organisation_id, job_id, occurred_at desc);
alter table public.scientific_engine_job_events enable row level security;
create policy scientific_engine_job_events_member_read
  on public.scientific_engine_job_events for select
  using (private.is_org_member(organisation_id));
revoke insert, update, delete on public.scientific_engine_job_events from anon, authenticated;

create or replace function private.record_scientific_engine_job_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text;
  v_from text;
  v_to text;
begin
  if tg_op = 'INSERT' then
    v_type := 'created';
    v_from := null;
    v_to := new.status;
  elsif old.status is distinct from new.status then
    v_from := old.status;
    v_to := new.status;
    v_type := case new.status
      when 'submitted' then 'submitted'
      when 'running' then 'started'
      when 'succeeded' then 'succeeded'
      when 'failed' then 'failed'
      when 'cancelled' then 'cancelled'
      when 'review_required' then 'review_required'
      else 'progress'
    end;
  else
    return new;
  end if;

  insert into public.scientific_engine_job_events
    (organisation_id, job_id, event_type, from_status, to_status, details, actor_id)
  values
    (new.organisation_id, new.id, v_type, v_from, v_to,
     jsonb_build_object('engine_key', new.engine_key, 'attempt_count', new.attempt_count),
     auth.uid());
  return new;
end;
$$;

drop trigger if exists scientific_engine_job_event_trigger on public.scientific_engine_jobs;
create trigger scientific_engine_job_event_trigger
  after insert or update of status on public.scientific_engine_jobs
  for each row execute function private.record_scientific_engine_job_event();

-- Backfill an initial event for jobs created before this event ledger existed.
insert into public.scientific_engine_job_events
  (organisation_id, job_id, event_type, to_status, details, actor_id)
select j.organisation_id, j.id, 'created', j.status,
       jsonb_build_object('engine_key', j.engine_key, 'backfilled', true),
       j.created_by
from public.scientific_engine_jobs j
where not exists (
  select 1 from public.scientific_engine_job_events e
  where e.job_id = j.id and e.organisation_id = j.organisation_id
);

create or replace function private.claim_scientific_engine_jobs(
  p_worker_id text,
  p_batch_size integer default 1,
  p_lease_seconds integer default 300
)
returns setof public.scientific_engine_jobs
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(btrim(p_worker_id), '') is null then
    raise exception 'worker_id is required';
  end if;
  if p_batch_size < 1 or p_batch_size > 10 then
    raise exception 'batch_size must be between 1 and 10';
  end if;
  if p_lease_seconds < 30 or p_lease_seconds > 3600 then
    raise exception 'lease_seconds must be between 30 and 3600';
  end if;

  return query
  with picked as (
    select j.id
    from public.scientific_engine_jobs j
    where j.status = 'queued'
      and j.available_at <= pg_catalog.clock_timestamp()
      and j.attempt_count < j.max_attempts
    order by j.priority desc, j.available_at, j.created_at
    for update skip locked
    limit p_batch_size
  )
  update public.scientific_engine_jobs j
  set status = 'running',
      attempt_count = j.attempt_count + 1,
      lease_owner = p_worker_id,
      lease_expires_at = pg_catalog.clock_timestamp() + make_interval(secs => p_lease_seconds),
      heartbeat_at = pg_catalog.clock_timestamp(),
      started_at = coalesce(j.started_at, pg_catalog.clock_timestamp()),
      failure_reason = null
  from picked
  where j.id = picked.id
  returning j.*;
end;
$$;

create or replace function private.requeue_expired_scientific_engine_jobs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with expired as (
    select id
    from public.scientific_engine_jobs
    where status = 'running'
      and lease_expires_at is not null
      and lease_expires_at < pg_catalog.clock_timestamp()
    for update skip locked
  )
  update public.scientific_engine_jobs j
  set status = case when j.attempt_count < j.max_attempts then 'queued' else 'failed' end,
      available_at = pg_catalog.clock_timestamp()
        + make_interval(secs => least(3600, (30 * power(2, greatest(j.attempt_count - 1, 0)))::integer)),
      lease_owner = null,
      lease_expires_at = null,
      heartbeat_at = null,
      completed_at = case when j.attempt_count < j.max_attempts then null else pg_catalog.clock_timestamp() end,
      failure_reason = case when j.attempt_count < j.max_attempts
        then 'Worker lease expired; job returned to queue.'
        else 'Worker lease expired after maximum attempts.' end
  from expired
  where j.id = expired.id;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function private.claim_scientific_engine_jobs(text, integer, integer) from public, anon, authenticated;
revoke all on function private.requeue_expired_scientific_engine_jobs() from public, anon, authenticated;
grant execute on function private.claim_scientific_engine_jobs(text, integer, integer) to service_role;
grant execute on function private.requeue_expired_scientific_engine_jobs() to service_role;

comment on table public.scientific_engine_job_events is
  'Append-only organisation-scoped lifecycle history for scientific engine jobs.';
comment on function private.claim_scientific_engine_jobs(text, integer, integer) is
  'Atomically claims queued jobs using SKIP LOCKED. Execute only with service_role.';
comment on function private.requeue_expired_scientific_engine_jobs() is
  'Requeues expired worker leases with bounded exponential backoff; fails jobs after max_attempts.';
