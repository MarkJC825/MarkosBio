-- Persist worker completion back into Outbreak Co-Pilot manifests without inventing scores.
create or replace function public.sync_outbreak_vina_batch_result()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item_id uuid;
  v_affinity numeric;
  v_run_id uuid;
  v_org uuid;
  v_status text;
  v_total integer;
  v_completed integer;
  v_failed integer;
begin
  if new.engine_key <> 'autodock_vina'
     or new.status not in ('succeeded','review_required','failed')
     or old.status is not distinct from new.status then
    return new;
  end if;

  begin
    v_item_id := nullif(new.input_snapshot->>'screening_batch_item_id','')::uuid;
  exception when others then
    return new;
  end;
  if v_item_id is null then return new; end if;

  v_affinity := coalesce(
    nullif(new.output_metadata->>'top_affinity_kcal','')::numeric,
    nullif(new.output_metadata->>'best_affinity_kcal','')::numeric,
    nullif(new.output_metadata->>'affinity_kcal','')::numeric,
    nullif(new.output_metadata->>'best_affinity','')::numeric,
    nullif(new.output_metadata #>> '{energies,0,0}','')::numeric,
    nullif(new.output_metadata #>> '{energies,0,0}','')::numeric
  );

  update public.screening_batch_items
  set execution_status = case when new.status in ('succeeded','review_required') then 'completed' else 'failed' end,
      affinity_kcal = v_affinity,
      worker_error = case when new.status='failed' then left(coalesce(new.failure_reason,'Vina worker failed.'),2000) else null end,
      completed_at = coalesce(new.completed_at,now()),
      updated_at = now()
  where id=v_item_id and organisation_id=new.organisation_id
  returning organisation_id into v_org;

  if v_org is null then return new; end if;

  update public.batch_screening_results
  set execution_status = case when new.status in ('succeeded','review_required') then 'completed' else 'failed' end,
      vina_affinity_kcal = v_affinity,
      screening_batch_item_id = v_item_id,
      failure_reason = case when new.status='failed' then left(coalesce(new.failure_reason,'Vina worker failed.'),2000) else null end,
      evidence_snapshot = evidence_snapshot || jsonb_build_object(
        'scientific_engine_job_id',new.id,
        'worker_status',new.status,
        'worker_output_metadata',coalesce(new.output_metadata,'{}'::jsonb),
        'score_available',v_affinity is not null
      ),
      updated_at=now()
  where screening_batch_item_id=v_item_id and organisation_id=new.organisation_id
  returning batch_run_id into v_run_id;

  if v_run_id is not null then
    select count(*),
      count(*) filter (where execution_status='completed'),
      count(*) filter (where execution_status='failed')
    into v_total,v_completed,v_failed
    from public.batch_screening_results
    where batch_run_id=v_run_id and organisation_id=new.organisation_id;

    update public.batch_screening_runs
    set total_compounds=v_total,
        completed_compounds=v_completed,
        failed_compounds=v_failed,
        status=case
          when v_completed+v_failed >= v_total and v_failed=0 then 'completed'
          when v_completed+v_failed >= v_total and v_completed=0 then 'failed'
          when v_completed+v_failed >= v_total then 'completed'
          else 'running' end,
        completed_at=case when v_completed+v_failed >= v_total then now() else null end,
        updated_at=now()
    where id=v_run_id and organisation_id=new.organisation_id;
  end if;

  update public.screening_batches
  set completed_ligands=(select count(*) from public.screening_batch_items where batch_id=(new.input_snapshot->>'screening_batch_id')::uuid and organisation_id=new.organisation_id and execution_status='completed'),
      failed_ligands=(select count(*) from public.screening_batch_items where batch_id=(new.input_snapshot->>'screening_batch_id')::uuid and organisation_id=new.organisation_id and execution_status='failed'),
      status=case when not exists(select 1 from public.screening_batch_items where batch_id=(new.input_snapshot->>'screening_batch_id')::uuid and organisation_id=new.organisation_id and execution_status in ('pending','queued','running')) then 'completed' else 'running' end,
      completed_at=case when not exists(select 1 from public.screening_batch_items where batch_id=(new.input_snapshot->>'screening_batch_id')::uuid and organisation_id=new.organisation_id and execution_status in ('pending','queued','running')) then now() else null end,
      updated_at=now()
  where id=(new.input_snapshot->>'screening_batch_id')::uuid and organisation_id=new.organisation_id;

  return new;
end;
$$;

drop trigger if exists trg_sync_outbreak_vina_batch_result on public.scientific_engine_jobs;
create trigger trg_sync_outbreak_vina_batch_result
after update of status on public.scientific_engine_jobs
for each row execute function public.sync_outbreak_vina_batch_result();
