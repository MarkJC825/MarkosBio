-- 0037: make failed worker attempts retryable with bounded exponential backoff.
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
    v_type := case
      when new.status = 'submitted' then 'submitted'
      when new.status = 'running' then 'started'
      when new.status = 'succeeded' then 'succeeded'
      when new.status = 'cancelled' then 'cancelled'
      when new.status = 'review_required' then 'review_required'
      when new.status = 'queued' and old.status = 'running'
        and new.failure_reason is not null then 'retried'
      when new.status = 'failed' and old.status = 'running'
        and coalesce(new.failure_reason,'') like 'Worker lease expired%' then 'lease_expired'
      when new.status = 'failed' then 'failed'
      else 'progress'
    end;
  else
    return new;
  end if;

  insert into public.scientific_engine_job_events
    (organisation_id, job_id, event_type, from_status, to_status, details, actor_id)
  values
    (new.organisation_id, new.id, v_type, v_from, v_to,
     jsonb_build_object('engine_key', new.engine_key, 'attempt_count', new.attempt_count,
                        'failure_reason', new.failure_reason),
     auth.uid());
  return new;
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
  set status = case
        when p_outcome = 'failed' and attempt_count < max_attempts then 'queued'
        else p_outcome
      end,
      available_at = case
        when p_outcome = 'failed' and attempt_count < max_attempts then
          pg_catalog.clock_timestamp()
          + pg_catalog.make_interval(secs => least(3600, (30 * power(2, greatest(attempt_count - 1, 0)))::integer))
        else available_at
      end,
      output_metadata = coalesce(p_output_metadata, '{}'::jsonb),
      output_files = coalesce(p_output_files, '[]'::jsonb),
      warnings = coalesce(p_warnings, '[]'::jsonb),
      failure_reason = case when p_outcome = 'failed'
        then left(coalesce(p_failure_reason, 'Worker reported failure.'), 2000) else null end,
      completed_at = case
        when p_outcome = 'failed' and attempt_count < max_attempts then null
        else pg_catalog.clock_timestamp()
      end,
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

revoke all on function public.finish_scientific_engine_job(uuid, text, text, jsonb, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.finish_scientific_engine_job(uuid, text, text, jsonb, jsonb, jsonb, text) to service_role;

comment on function public.finish_scientific_engine_job(uuid, text, text, jsonb, jsonb, jsonb, text) is
  'Persists job completion; retryable failed attempts are requeued with bounded exponential backoff until max_attempts is reached.';
