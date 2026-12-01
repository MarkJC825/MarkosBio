-- 0034: service-role-only RPC surface for external scientific workers.
-- PostgREST can expose public RPCs while the implementation remains in the private schema.

create or replace function public.claim_scientific_engine_jobs(
  p_worker_id text,
  p_batch_size integer default 1,
  p_lease_seconds integer default 300
)
returns setof public.scientific_engine_jobs
language sql
security definer
set search_path = ''
as $$
  select * from private.claim_scientific_engine_jobs(
    p_worker_id, p_batch_size, p_lease_seconds
  );
$$;

create or replace function public.heartbeat_scientific_engine_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_seconds integer default 300,
  p_progress_percent smallint default null,
  p_progress_message text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  if p_lease_seconds < 30 or p_lease_seconds > 3600 then
    raise exception 'lease_seconds must be between 30 and 3600';
  end if;
  if p_progress_percent is not null and (p_progress_percent < 0 or p_progress_percent > 100) then
    raise exception 'progress_percent must be between 0 and 100';
  end if;

  update public.scientific_engine_jobs
  set heartbeat_at = pg_catalog.clock_timestamp(),
      lease_expires_at = pg_catalog.clock_timestamp() + pg_catalog.make_interval(secs => p_lease_seconds),
      progress_percent = coalesce(p_progress_percent, progress_percent),
      progress_message = coalesce(left(p_progress_message, 500), progress_message)
  where id = p_job_id
    and status = 'running'
    and lease_owner = p_worker_id
    and lease_expires_at > pg_catalog.clock_timestamp()
  returning organisation_id into v_org;

  if v_org is null then return false; end if;

  insert into public.scientific_engine_job_events
    (organisation_id, job_id, event_type, from_status, to_status, details)
  values
    (v_org, p_job_id,
     case when p_progress_percent is null and p_progress_message is null then 'heartbeat' else 'progress' end,
     'running', 'running',
     jsonb_build_object('worker_id', p_worker_id, 'progress_percent', p_progress_percent,
                        'progress_message', left(p_progress_message, 500)));
  return true;
end;
$$;

create or replace function public.finish_scientific_engine_job(
  p_job_id uuid,
  p_worker_id text,
  p_outcome text,
  p_output_metadata jsonb default '{}'::jsonb,
  p_output_files jsonb default '[]'::jsonb,
  p_warnings jsonb default '[]'::jsonb,
  p_failure_reason text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  if p_outcome not in ('succeeded','failed','review_required') then
    raise exception 'outcome must be succeeded, failed or review_required';
  end if;
  if pg_catalog.jsonb_typeof(coalesce(p_output_metadata, '{}'::jsonb)) <> 'object'
     or pg_catalog.jsonb_typeof(coalesce(p_output_files, '[]'::jsonb)) <> 'array'
     or pg_catalog.jsonb_typeof(coalesce(p_warnings, '[]'::jsonb)) <> 'array' then
    raise exception 'output_metadata must be an object and output_files/warnings must be arrays';
  end if;

  update public.scientific_engine_jobs
  set status = p_outcome,
      output_metadata = coalesce(p_output_metadata, '{}'::jsonb),
      output_files = coalesce(p_output_files, '[]'::jsonb),
      warnings = coalesce(p_warnings, '[]'::jsonb),
      failure_reason = case when p_outcome = 'failed' then left(coalesce(p_failure_reason, 'Worker reported failure.'), 2000) else null end,
      completed_at = pg_catalog.clock_timestamp(),
      progress_percent = case when p_outcome = 'succeeded' then 100 else progress_percent end,
      lease_owner = null,
      lease_expires_at = null,
      heartbeat_at = null
  where id = p_job_id
    and status = 'running'
    and lease_owner = p_worker_id
    and lease_expires_at > pg_catalog.clock_timestamp()
  returning organisation_id into v_org;

  if v_org is null then return false; end if;
  return true;
end;
$$;

create or replace function public.requeue_expired_scientific_engine_jobs()
returns integer
language sql
security definer
set search_path = ''
as $$
  select private.requeue_expired_scientific_engine_jobs();
$$;

revoke all on function public.claim_scientific_engine_jobs(text, integer, integer) from public, anon, authenticated;
revoke all on function public.heartbeat_scientific_engine_job(uuid, text, integer, smallint, text) from public, anon, authenticated;
revoke all on function public.finish_scientific_engine_job(uuid, text, text, jsonb, jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.requeue_expired_scientific_engine_jobs() from public, anon, authenticated;
grant execute on function public.claim_scientific_engine_jobs(text, integer, integer) to service_role;
grant execute on function public.heartbeat_scientific_engine_job(uuid, text, integer, smallint, text) to service_role;
grant execute on function public.finish_scientific_engine_job(uuid, text, text, jsonb, jsonb, jsonb, text) to service_role;
grant execute on function public.requeue_expired_scientific_engine_jobs() to service_role;

comment on function public.claim_scientific_engine_jobs(text, integer, integer) is
  'Service-role-only PostgREST wrapper for atomically claiming scientific jobs.';
comment on function public.heartbeat_scientific_engine_job(uuid, text, integer, smallint, text) is
  'Extends a valid worker lease and appends a heartbeat/progress event.';
comment on function public.finish_scientific_engine_job(uuid, text, text, jsonb, jsonb, jsonb, text) is
  'Completes a job only for the current unexpired lease owner.';
