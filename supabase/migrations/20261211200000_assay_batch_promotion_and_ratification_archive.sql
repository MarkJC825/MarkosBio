-- Persist an idempotent, auditable promotion from one simulated assay batch to its 4PL fit.
create table if not exists public.assay_batch_promotions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  experiment_id uuid not null,
  observation_set_sha256 text not null check (observation_set_sha256 ~ '^[0-9a-f]{64}$'),
  observation_count integer not null check (observation_count between 4 and 96),
  observation_ids uuid[] not null,
  provenance_type text not null,
  endpoint text not null,
  concentration_unit text not null,
  response_unit text not null,
  dose_response_curve_id uuid,
  fit_parameters jsonb not null,
  diagnostics jsonb not null default '{}'::jsonb,
  status text not null default 'promoted' check (status in ('promoted','review_required')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organisation_id, experiment_id, observation_set_sha256),
  foreign key (experiment_id, organisation_id)
    references public.experiments(id, organisation_id) on delete cascade,
  foreign key (programme_id, organisation_id)
    references public.programmes(id, organisation_id) on delete set null (programme_id),
  foreign key (dose_response_curve_id)
    references public.dose_response_curves(id) on delete set null
);

create index if not exists assay_batch_promotions_org_created_idx
  on public.assay_batch_promotions(organisation_id, created_at desc);

alter table public.assay_batch_promotions enable row level security;
drop policy if exists assay_batch_promotions_member_read on public.assay_batch_promotions;
create policy assay_batch_promotions_member_read on public.assay_batch_promotions
  for select to authenticated using (private.is_org_member(organisation_id));
grant select on public.assay_batch_promotions to authenticated;
grant all on public.assay_batch_promotions to service_role;

-- The reservation ledger is organisation-scoped and was missing its read policy.
drop policy if exists simulation_seed_reservations_member_read on public.simulation_seed_reservations;
create policy simulation_seed_reservations_member_read on public.simulation_seed_reservations
  for select to authenticated using (private.is_org_member(organisation_id));
drop policy if exists simulation_seed_reservations_researcher_insert on public.simulation_seed_reservations;
create policy simulation_seed_reservations_researcher_insert on public.simulation_seed_reservations
  for insert to authenticated with check (private.has_org_role(organisation_id, array['owner','admin','principal_investigator','researcher']));
grant select, insert on public.simulation_seed_reservations to authenticated;

create or replace function private.promote_assay_observation_batch(
  p_organisation_id uuid,
  p_actor_id uuid,
  p_experiment_id uuid,
  p_observation_ids uuid[],
  p_concentration_unit text,
  p_response_definition text,
  p_fit_parameters jsonb,
  p_diagnostics jsonb,
  p_provenance_type text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_experiment public.experiments%rowtype;
  v_count integer;
  v_distinct_concentrations integer;
  v_endpoint text;
  v_response_unit text;
  v_concentration_unit text;
  v_provenance text;
  v_ids uuid[];
  v_hash text;
  v_existing public.assay_batch_promotions%rowtype;
  v_promotion_id uuid;
  v_curve_id uuid;
  v_status text;
begin
  if p_actor_id is null or not exists (
    select 1 from public.organisation_memberships m
    where m.organisation_id=p_organisation_id and m.user_id=p_actor_id
      and m.role=any(array['owner','admin','principal_investigator','researcher'])
  ) then raise exception 'Authorised organisation researcher required'; end if;
  if coalesce(array_length(p_observation_ids,1),0) < 4
     or coalesce(array_length(p_observation_ids,1),0) > 96 then
    raise exception 'Promotion requires 4 to 96 source observations';
  end if;
  if jsonb_typeof(p_fit_parameters) <> 'object' or jsonb_typeof(coalesce(p_diagnostics,'{}'::jsonb)) <> 'object' then
    raise exception 'Fit parameters and diagnostics must be JSON objects';
  end if;
  if coalesce(p_fit_parameters->>'converged','false') not in ('true','false') then
    raise exception 'Fit convergence status is required';
  end if;

  select * into v_experiment from public.experiments e
  where e.id=p_experiment_id and e.organisation_id=p_organisation_id
    and e.workspace_mode='sandbox'
    and e.sample_manifest->>'simulationTwin'='true'
  for update;
  if not found then raise exception 'A persisted simulation-twin experiment is required'; end if;

  select array_agg(x order by x), count(*) into v_ids, v_count
  from (select distinct unnest(p_observation_ids) as x) q;
  if v_count <> array_length(p_observation_ids,1) then
    raise exception 'Duplicate observation identifiers are not allowed';
  end if;

  select count(*), count(distinct a.concentration_numeric),
         min(a.endpoint), min(a.unit), min(a.concentration_unit), min(a.provenance_type)
    into v_count, v_distinct_concentrations, v_endpoint, v_response_unit, v_concentration_unit, v_provenance
  from public.assay_results a
  where a.organisation_id=p_organisation_id and a.experiment_id=p_experiment_id
    and a.id=any(v_ids) and a.is_synthetic=true and a.provenance_type like 'simulated_%'
    and a.is_excluded=false and a.control_role='test_sample'
    and a.concentration_numeric>0 and a.value_numeric is not null;
  if v_count <> array_length(v_ids,1) then
    raise exception 'Every promoted observation must be an eligible, persisted synthetic test-sample result in this experiment';
  end if;
  if v_distinct_concentrations < 4 then raise exception 'At least four distinct positive concentrations are required for 4PL fitting'; end if;
  if exists (
    select 1 from public.assay_results a
    where a.organisation_id=p_organisation_id and a.experiment_id=p_experiment_id
      and a.id=any(v_ids)
      and (a.endpoint<>v_endpoint or coalesce(a.unit,'')<>coalesce(v_response_unit,'')
        or coalesce(a.concentration_unit,'')<>coalesce(v_concentration_unit,'')
        or a.provenance_type<>v_provenance
        or a.programme_id is distinct from v_experiment.programme_id)
  ) then raise exception 'Mixed endpoint, unit, provenance or programme observations cannot be promoted together'; end if;
  if v_concentration_unit is distinct from p_concentration_unit then
    raise exception 'The fitted concentration unit does not match the persisted observations';
  end if;
  if v_provenance is distinct from p_provenance_type then
    raise exception 'The fitted provenance does not match the persisted observations';
  end if;
  if position(v_endpoint in p_response_definition) <> 1 then
    raise exception 'The response definition must begin with the source endpoint';
  end if;

  v_hash := encode(extensions.digest(convert_to(array_to_string(v_ids,','),'UTF8'),'sha256'),'hex');
  select * into v_existing from public.assay_batch_promotions p
  where p.organisation_id=p_organisation_id and p.experiment_id=p_experiment_id
    and p.observation_set_sha256=v_hash;
  if found then
    return jsonb_build_object('promotion_id',v_existing.id,'curve_id',v_existing.dose_response_curve_id,
      'status',v_existing.status,'idempotent_replay',true,'observation_count',v_existing.observation_count);
  end if;

  v_status := case when (p_fit_parameters->>'converged')::boolean then 'promoted' else 'review_required' end;
  insert into public.dose_response_curves(
    organisation_id,programme_id,experiment_id,compound_id,target_id,
    concentration_unit,response_definition,observations,fit_parameters,diagnostics,
    is_provisional,workspace_mode,source_observation_ids,provenance_type,created_by
  )
  select p_organisation_id,v_experiment.programme_id,v_experiment.id,v_experiment.compound_id,v_experiment.target_id,
    v_concentration_unit,p_response_definition,
    (select jsonb_agg(jsonb_build_object('concentration',a.concentration_numeric,'response',a.value_numeric) order by a.concentration_numeric,a.replicate_number,a.id)
     from public.assay_results a where a.organisation_id=p_organisation_id and a.id=any(v_ids)),
    p_fit_parameters,p_diagnostics,not (p_fit_parameters->>'converged')::boolean,'sandbox',v_ids,v_provenance,p_actor_id
  returning id into v_curve_id;

  insert into public.assay_batch_promotions(
    organisation_id,programme_id,experiment_id,observation_set_sha256,observation_count,
    observation_ids,provenance_type,endpoint,concentration_unit,response_unit,
    dose_response_curve_id,fit_parameters,diagnostics,status,created_by
  ) values (
    p_organisation_id,v_experiment.programme_id,p_experiment_id,v_hash,array_length(v_ids,1),
    v_ids,v_provenance,v_endpoint,v_concentration_unit,v_response_unit,
    v_curve_id,p_fit_parameters,coalesce(p_diagnostics,'{}'::jsonb),v_status,p_actor_id
  ) returning id into v_promotion_id;

  return jsonb_build_object('promotion_id',v_promotion_id,'curve_id',v_curve_id,
    'status',v_status,'idempotent_replay',false,'observation_count',array_length(v_ids,1),
    'observation_set_sha256',v_hash);
end;
$$;

revoke all on function private.promote_assay_observation_batch(uuid,uuid,uuid,uuid[],text,text,jsonb,jsonb,text) from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.promote_assay_observation_batch(uuid,uuid,uuid,uuid[],text,text,jsonb,jsonb,text) to service_role;

create or replace function public.promote_assay_observation_batch(
  p_organisation_id uuid,p_actor_id uuid,p_experiment_id uuid,p_observation_ids uuid[],
  p_concentration_unit text,p_response_definition text,p_fit_parameters jsonb,
  p_diagnostics jsonb,p_provenance_type text
) returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.promote_assay_observation_batch(
    p_organisation_id,p_actor_id,p_experiment_id,p_observation_ids,
    p_concentration_unit,p_response_definition,p_fit_parameters,p_diagnostics,p_provenance_type
  );
$$;
revoke all on function public.promote_assay_observation_batch(uuid,uuid,uuid,uuid[],text,text,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.promote_assay_observation_batch(uuid,uuid,uuid,uuid[],text,text,jsonb,jsonb,text) to service_role;

-- Trigger functions are invoked by PostgreSQL itself; callers must not be able to invoke
-- the SECURITY DEFINER snapshot routine through the exposed Data API.
revoke all on function public.create_ratified_gate_dossier_snapshot() from public,anon,authenticated;
