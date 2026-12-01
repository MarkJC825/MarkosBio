-- 0035: worker allow-list claiming prevents a CPU worker from taking unsupported GPU/MD jobs.
create or replace function private.claim_scientific_engine_jobs_for_engines(
  p_worker_id text,
  p_engine_keys text[],
  p_batch_size integer default 1,
  p_lease_seconds integer default 300
)
returns setof public.scientific_engine_jobs
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(btrim(p_worker_id), '') is null then raise exception 'worker_id is required'; end if;
  if p_engine_keys is null or pg_catalog.cardinality(p_engine_keys) = 0 then
    raise exception 'At least one supported engine key is required';
  end if;
  if p_batch_size < 1 or p_batch_size > 10 then raise exception 'batch_size must be between 1 and 10'; end if;
  if p_lease_seconds < 30 or p_lease_seconds > 3600 then raise exception 'lease_seconds must be between 30 and 3600'; end if;

  return query
  with picked as (
    select j.id
    from public.scientific_engine_jobs j
    where j.status = 'queued'
      and j.engine_key = any(p_engine_keys)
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
      lease_expires_at = pg_catalog.clock_timestamp() + pg_catalog.make_interval(secs => p_lease_seconds),
      heartbeat_at = pg_catalog.clock_timestamp(),
      started_at = coalesce(j.started_at, pg_catalog.clock_timestamp()),
      failure_reason = null
  from picked
  where j.id = picked.id
  returning j.*;
end;
$$;

create or replace function public.claim_scientific_engine_jobs_for_engines(
  p_worker_id text,
  p_engine_keys text[],
  p_batch_size integer default 1,
  p_lease_seconds integer default 300
)
returns setof public.scientific_engine_jobs
language sql
security definer
set search_path = ''
as $$
  select * from private.claim_scientific_engine_jobs_for_engines(
    p_worker_id, p_engine_keys, p_batch_size, p_lease_seconds
  );
$$;

revoke all on function private.claim_scientific_engine_jobs_for_engines(text,text[],integer,integer) from public, anon, authenticated;
revoke all on function public.claim_scientific_engine_jobs_for_engines(text,text[],integer,integer) from public, anon, authenticated;
grant execute on function private.claim_scientific_engine_jobs_for_engines(text,text[],integer,integer) to service_role;
grant execute on function public.claim_scientific_engine_jobs_for_engines(text,text[],integer,integer) to service_role;

comment on function public.claim_scientific_engine_jobs_for_engines(text,text[],integer,integer) is
  'Claims only jobs supported by this worker, leaving GPU and unconfigured engines queued for another worker.';
