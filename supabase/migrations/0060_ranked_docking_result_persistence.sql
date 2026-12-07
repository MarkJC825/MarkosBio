-- Preserve every AutoDock Vina mode as a separately ranked screening result.
-- The previous unique key prevented storing multiple modes for one compound/job.

alter table public.screening_results
  drop constraint if exists screening_results_screening_job_id_compound_id_score_name_key;

alter table public.screening_results
  add constraint screening_results_job_compound_score_rank_key
  unique (screening_job_id, compound_id, score_name, rank);

create or replace function public.rebuild_screening_result_rows(p_screening_job_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_job public.screening_jobs%rowtype;
  v_count integer := 0;
begin
  select * into v_job
  from public.screening_jobs
  where id = p_screening_job_id;

  if not found then
    raise exception 'Screening job not found or not accessible';
  end if;
  if v_job.status <> 'completed' then
    raise exception 'Only completed screening jobs can be indexed';
  end if;
  if v_job.compound_id is null then
    raise exception 'Completed docking job has no registered compound';
  end if;

  insert into public.screening_results (
    organisation_id, screening_job_id, compound_id, score_name,
    score_value, score_unit, rank, raw_output_reference,
    interpretation, limitations
  )
  select
    v_job.organisation_id, v_job.id, v_job.compound_id, 'vina_affinity',
    case
      when jsonb_typeof(mode.value) = 'array'
        and trim(mode.value->>0) ~ '^-?[0-9]+([.][0-9]+)?$'
        then trim(mode.value->>0)::numeric
      when jsonb_typeof(mode.value) = 'object'
        and trim(coalesce(mode.value->>'affinity', mode.value->>'binding_energy', mode.value->>'energy','')) ~ '^-?[0-9]+([.][0-9]+)?$'
        then trim(coalesce(mode.value->>'affinity', mode.value->>'binding_energy', mode.value->>'energy'))::numeric
      else null
    end,
    'kcal/mol',
    case
      when jsonb_typeof(mode.value) = 'object' and coalesce(mode.value->>'mode','') ~ '^[0-9]+$'
        then (mode.value->>'mode')::integer
      else mode.ordinality::integer
    end,
    'screening_jobs:' || v_job.id::text,
    'AutoDock Vina scoring output; not an experimentally measured binding free energy.',
    'Docking scores are approximate computational estimates and do not establish binding, efficacy or safety.'
  from jsonb_array_elements(coalesce(v_job.ranked_modes, '[]'::jsonb))
       with ordinality as mode(value, ordinality)
  where
    (jsonb_typeof(mode.value) = 'array' and trim(coalesce(mode.value->>0,'')) ~ '^-?[0-9]+([.][0-9]+)?$')
    or
    (jsonb_typeof(mode.value) = 'object' and trim(coalesce(mode.value->>'affinity', mode.value->>'binding_energy', mode.value->>'energy','')) ~ '^-?[0-9]+([.][0-9]+)?$')
  on conflict (screening_job_id, compound_id, score_name, rank)
  do update set
    organisation_id = excluded.organisation_id,
    score_value = excluded.score_value,
    score_unit = excluded.score_unit,
    raw_output_reference = excluded.raw_output_reference,
    interpretation = excluded.interpretation,
    limitations = excluded.limitations;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.rebuild_screening_result_rows(uuid) from public, anon;
grant execute on function public.rebuild_screening_result_rows(uuid) to authenticated;
