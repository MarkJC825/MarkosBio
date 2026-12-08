-- Unified scientific workspace: tenant-safe sandboxing, method-defined assays,
-- reviewable QC decisions, reproducible analysis runs and programme research tracks.

alter table public.programmes
  add column if not exists workspace_mode text not null default 'live'
  check (workspace_mode in ('live','sandbox'));
alter table public.user_workspace_preferences
  add column if not exists active_environment text not null default 'live'
  check (active_environment in ('live','sandbox'));

-- The flagship synthetic outbreak programme is explicitly sandbox-only.
update public.programmes
set workspace_mode='sandbox'
where scenario_key is not null
  and (scenario_key ilike '%demo%' or scenario_key ilike '%nova%');

alter table public.experiments
  add column if not exists workspace_mode text not null default 'live',
  add column if not exists assay_method_version_id uuid;
alter table public.assay_results
  add column if not exists workspace_mode text not null default 'live',
  add column if not exists assay_method_version_id uuid,
  add column if not exists endpoint_key text,
  add column if not exists well_id text,
  add column if not exists import_batch_id uuid,
  add column if not exists is_synthetic boolean not null default false;
alter table public.dose_response_curves
  add column if not exists workspace_mode text not null default 'live',
  add column if not exists analysis_run_id uuid,
  add column if not exists source_observation_ids uuid[] not null default '{}';

update public.experiments e set workspace_mode=p.workspace_mode
from public.programmes p where p.id=e.programme_id and e.workspace_mode<>p.workspace_mode;
update public.assay_results a set workspace_mode=e.workspace_mode
from public.experiments e where e.id=a.experiment_id and a.workspace_mode<>e.workspace_mode;
update public.dose_response_curves d set workspace_mode=e.workspace_mode
from public.experiments e where e.id=d.experiment_id and d.workspace_mode<>e.workspace_mode;

create or replace function private.active_workspace_environment(p_organisation_id uuid)
returns text
language sql stable
set search_path=''
as $$
  select coalesce((
    select pref.active_environment
    from public.user_workspace_preferences pref
    where pref.organisation_id=p_organisation_id
      and pref.user_id=(select auth.uid())
  ),'live');
$$;
revoke all on function private.active_workspace_environment(uuid) from public, anon;
grant execute on function private.active_workspace_environment(uuid) to authenticated;

create or replace function private.programme_in_active_environment(p_organisation_id uuid,p_programme_id uuid)
returns boolean
language sql stable
set search_path=''
as $$
  select exists(
    select 1 from public.programmes p
    where p.id=p_programme_id and p.organisation_id=p_organisation_id
      and p.workspace_mode=private.active_workspace_environment(p_organisation_id)
  );
$$;
revoke all on function private.programme_in_active_environment(uuid,uuid) from public, anon;
grant execute on function private.programme_in_active_environment(uuid,uuid) to authenticated;

-- Restrictive policies compose with existing tenant/role policies instead of replacing them.
drop policy if exists programmes_environment_guard on public.programmes;
create policy programmes_environment_guard on public.programmes
  as restrictive for all to authenticated
  using (workspace_mode=private.active_workspace_environment(organisation_id))
  with check (workspace_mode=private.active_workspace_environment(organisation_id));

drop policy if exists experiments_environment_guard on public.experiments;
create policy experiments_environment_guard on public.experiments
  as restrictive for all to authenticated
  using (workspace_mode=private.active_workspace_environment(organisation_id))
  with check (workspace_mode=private.active_workspace_environment(organisation_id));
drop policy if exists assay_results_environment_guard on public.assay_results;
create policy assay_results_environment_guard on public.assay_results
  as restrictive for all to authenticated
  using (workspace_mode=private.active_workspace_environment(organisation_id))
  with check (
    workspace_mode=private.active_workspace_environment(organisation_id)
    and not (is_synthetic and workspace_mode='live')
  );
drop policy if exists dose_response_curves_environment_guard on public.dose_response_curves;
create policy dose_response_curves_environment_guard on public.dose_response_curves
  as restrictive for all to authenticated
  using (workspace_mode=private.active_workspace_environment(organisation_id))
  with check (workspace_mode=private.active_workspace_environment(organisation_id));

-- Any tenant table carrying a programme_id is additionally constrained to the active
-- programme environment. Existing organisation/role policies remain in force.
do $$
declare r record;
begin
  for r in
    select c.table_name
    from information_schema.columns c
    join information_schema.columns o on o.table_schema=c.table_schema
      and o.table_name=c.table_name and o.column_name='organisation_id'
    join pg_class pc on pc.relname=c.table_name
    join pg_namespace pn on pn.oid=pc.relnamespace and pn.nspname='public'
    where c.table_schema='public' and c.column_name='programme_id'
      and c.table_name not in ('programmes','experiments','assay_results','dose_response_curves')
      and pc.relrowsecurity
  loop
    execute format('drop policy if exists workspace_programme_environment_guard on public.%I',r.table_name);
    execute format(
      'create policy workspace_programme_environment_guard on public.%I as restrictive for all to authenticated using (programme_id is null or private.programme_in_active_environment(organisation_id,programme_id)) with check (programme_id is null or private.programme_in_active_environment(organisation_id,programme_id))',
      r.table_name
    );
  end loop;
end $$;

create table if not exists public.programme_research_tracks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid not null,
  track_key text not null check (track_key in (
    'small_molecule_discovery','vaccine_immunoinformatics','diagnostic_research',
    'natural_product_research','experimental_validation','literature_research'
  )),
  is_primary boolean not null default false,
  enabled boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (programme_id,track_key),
  foreign key (programme_id,organisation_id)
    references public.programmes(id,organisation_id) on delete cascade
);
create unique index if not exists programme_research_tracks_one_primary_idx
  on public.programme_research_tracks(programme_id) where is_primary and enabled;
create index if not exists programme_research_tracks_org_programme_idx
  on public.programme_research_tracks(organisation_id,programme_id);
alter table public.programme_research_tracks enable row level security;
create policy programme_research_tracks_member_read on public.programme_research_tracks
  for select to authenticated using (private.is_org_member(organisation_id));
create policy programme_research_tracks_researcher_write on public.programme_research_tracks
  for all to authenticated
  using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy programme_research_tracks_environment_guard on public.programme_research_tracks
  as restrictive for all to authenticated
  using (private.programme_in_active_environment(organisation_id,programme_id))
  with check (private.programme_in_active_environment(organisation_id,programme_id));

create table if not exists public.assay_method_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  method_code text,
  title text not null check (length(trim(title)) between 2 and 180),
  version_number integer not null default 1 check (version_number>0),
  method_kind text not null default 'custom',
  endpoint_definitions jsonb not null default '[]'::jsonb
    check (jsonb_typeof(endpoint_definitions)='array'),
  control_definitions jsonb not null default '{}'::jsonb,
  normalization_config jsonb not null default '{}'::jsonb,
  model_options jsonb not null default '[]'::jsonb,
  review_required boolean not null default false,
  status text not null default 'draft'
    check (status in ('draft','approved','retired')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id,organisation_id),
  unique (programme_id,method_code,version_number),
  foreign key (programme_id,organisation_id)
    references public.programmes(id,organisation_id) on delete set null (programme_id)
);
create index if not exists assay_method_versions_org_programme_idx
  on public.assay_method_versions(organisation_id,programme_id,status,created_at desc);
alter table public.assay_method_versions enable row level security;
create policy assay_method_versions_member_read on public.assay_method_versions
  for select to authenticated using (private.is_org_member(organisation_id));
create policy assay_method_versions_researcher_write on public.assay_method_versions
  for all to authenticated
  using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy assay_method_versions_environment_guard on public.assay_method_versions
  as restrictive for all to authenticated
  using (programme_id is null or private.programme_in_active_environment(organisation_id,programme_id))
  with check (programme_id is null or private.programme_in_active_environment(organisation_id,programme_id));

alter table public.experiments
  add constraint experiments_assay_method_version_fk
  foreign key (assay_method_version_id,organisation_id)
  references public.assay_method_versions(id,organisation_id) on delete set null (assay_method_version_id);
alter table public.assay_results
  add constraint assay_results_assay_method_version_fk
  foreign key (assay_method_version_id,organisation_id)
  references public.assay_method_versions(id,organisation_id) on delete set null (assay_method_version_id);

create or replace function private.enforce_assay_observation_integrity()
returns trigger language plpgsql set search_path=''
as $$
declare exp public.experiments%rowtype; method public.assay_method_versions%rowtype; endpoint jsonb;
begin
  select * into exp from public.experiments
  where id=new.experiment_id and organisation_id=new.organisation_id;
  if not found then raise exception 'Observation experiment is outside the active organisation'; end if;
  new.programme_id:=exp.programme_id;
  new.workspace_mode:=exp.workspace_mode;
  if new.workspace_mode='live' and new.is_synthetic then
    raise exception 'Synthetic/demo observations cannot be recorded in the live research environment';
  end if;
  if exp.assay_method_version_id is not null then
    select * into method from public.assay_method_versions
    where id=exp.assay_method_version_id and organisation_id=new.organisation_id;
    if not found then raise exception 'The experiment assay method version is unavailable'; end if;
    new.assay_method_version_id:=method.id;
    endpoint:=(
      select item from jsonb_array_elements(method.endpoint_definitions) item
      where lower(coalesce(item->>'key',''))=lower(coalesce(new.endpoint_key,new.endpoint))
         or lower(coalesce(item->>'label',''))=lower(new.endpoint)
      limit 1
    );
    if endpoint is null then
      raise exception 'Endpoint "%" is not defined by assay method version %',new.endpoint,method.title;
    end if;
    new.endpoint_key:=coalesce(endpoint->>'key',new.endpoint_key);
  end if;
  return new;
end $$;
drop trigger if exists assay_observation_integrity on public.assay_results;
create trigger assay_observation_integrity
  before insert or update of experiment_id,endpoint,endpoint_key,assay_method_version_id,workspace_mode,is_synthetic
  on public.assay_results for each row execute function private.enforce_assay_observation_integrity();
revoke all on function private.enforce_assay_observation_integrity() from public,anon,authenticated;

-- Submitted raw measurement fields are immutable. Review decisions and corrections are
-- represented by append-only review/amendment records, not silent edits.
create or replace function private.protect_raw_assay_observation()
returns trigger language plpgsql set search_path=''
as $$
begin
  if row(new.experiment_id,new.endpoint,new.endpoint_key,new.value_numeric,new.value_text,new.unit,
         new.concentration_numeric,new.concentration_unit,new.replicate_label,new.replicate_number,
         new.replicate_type,new.control_role,new.sample_id,new.compound_id,new.target_id,
         new.assay_conditions,new.raw_data_reference,new.well_id,new.import_batch_id)
     is distinct from
     row(old.experiment_id,old.endpoint,old.endpoint_key,old.value_numeric,old.value_text,old.unit,
         old.concentration_numeric,old.concentration_unit,old.replicate_label,old.replicate_number,
         old.replicate_type,old.control_role,old.sample_id,old.compound_id,old.target_id,
         old.assay_conditions,old.raw_data_reference,old.well_id,old.import_batch_id) then
    raise exception 'Raw assay observations are append-only. Record a traceable amendment instead of overwriting submitted measurements.';
  end if;
  return new;
end $$;
drop trigger if exists protect_raw_assay_observation on public.assay_results;
create trigger protect_raw_assay_observation before update on public.assay_results
  for each row execute function private.protect_raw_assay_observation();
revoke all on function private.protect_raw_assay_observation() from public,anon,authenticated;

create table if not exists public.assay_observation_reviews (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  experiment_id uuid not null,
  observation_id uuid not null,
  decision text not null check (decision in ('include','exclude')),
  reason text not null check (length(trim(reason)) between 3 and 1200),
  reviewer_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (experiment_id,organisation_id)
    references public.experiments(id,organisation_id) on delete cascade,
  foreign key (observation_id,organisation_id)
    references public.assay_results(id,organisation_id) on delete cascade,
  foreign key (programme_id,organisation_id)
    references public.programmes(id,organisation_id) on delete set null (programme_id)
);
create index if not exists assay_observation_reviews_latest_idx
  on public.assay_observation_reviews(organisation_id,observation_id,created_at desc);
alter table public.assay_observation_reviews enable row level security;
create policy assay_observation_reviews_member_read on public.assay_observation_reviews
  for select to authenticated using (private.is_org_member(organisation_id));
create policy assay_observation_reviews_researcher_insert on public.assay_observation_reviews
  for insert to authenticated with check (
    reviewer_id=(select auth.uid())
    and private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher','reviewer'])
  );
create policy assay_observation_reviews_no_client_update on public.assay_observation_reviews
  for update to authenticated using (false) with check (false);
create policy assay_observation_reviews_no_client_delete on public.assay_observation_reviews
  for delete to authenticated using (false);
create policy assay_observation_reviews_environment_guard on public.assay_observation_reviews
  as restrictive for all to authenticated
  using (programme_id is null or private.programme_in_active_environment(organisation_id,programme_id))
  with check (programme_id is null or private.programme_in_active_environment(organisation_id,programme_id));

create or replace function private.validate_assay_observation_review()
returns trigger language plpgsql set search_path=''
as $$
declare obs public.assay_results%rowtype;
begin
  select * into obs from public.assay_results
  where id=new.observation_id and organisation_id=new.organisation_id
    and experiment_id=new.experiment_id;
  if not found then raise exception 'Review must reference an observation in the selected experiment'; end if;
  new.programme_id:=obs.programme_id;
  if obs.workspace_mode<>private.active_workspace_environment(new.organisation_id) then
    raise exception 'Observation is outside the active research environment';
  end if;
  return new;
end $$;
drop trigger if exists validate_assay_observation_review on public.assay_observation_reviews;
create trigger validate_assay_observation_review before insert on public.assay_observation_reviews
  for each row execute function private.validate_assay_observation_review();
revoke all on function private.validate_assay_observation_review() from public,anon,authenticated;

create table if not exists public.assay_analysis_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  experiment_id uuid not null,
  assay_method_version_id uuid,
  version_number integer not null default 1 check (version_number>0),
  analysis_kind text not null check (analysis_kind in ('descriptive','qc','dose_response','other_model')),
  endpoint_key text,
  endpoint_label text not null,
  model_key text,
  normalization_config jsonb not null default '{}'::jsonb,
  control_config jsonb not null default '{}'::jsonb,
  input_observation_ids uuid[] not null default '{}',
  included_observation_ids uuid[] not null default '{}',
  excluded_observation_ids uuid[] not null default '{}',
  parameters jsonb not null default '{}'::jsonb,
  diagnostics jsonb not null default '{}'::jsonb,
  results jsonb not null default '{}'::jsonb,
  software_name text not null default 'Markos Bio OS',
  software_version text,
  status text not null default 'completed' check (status in ('draft','completed','provisional','superseded')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id,organisation_id),
  foreign key (experiment_id,organisation_id)
    references public.experiments(id,organisation_id) on delete cascade,
  foreign key (programme_id,organisation_id)
    references public.programmes(id,organisation_id) on delete set null (programme_id),
  foreign key (assay_method_version_id,organisation_id)
    references public.assay_method_versions(id,organisation_id) on delete set null (assay_method_version_id)
);
create index if not exists assay_analysis_runs_experiment_idx
  on public.assay_analysis_runs(organisation_id,experiment_id,created_at desc);
alter table public.assay_analysis_runs enable row level security;
create policy assay_analysis_runs_member_read on public.assay_analysis_runs
  for select to authenticated using (private.is_org_member(organisation_id));
create policy assay_analysis_runs_researcher_insert on public.assay_analysis_runs
  for insert to authenticated with check (created_by=(select auth.uid()) and private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy assay_analysis_runs_no_client_update on public.assay_analysis_runs
  for update to authenticated using (false) with check (false);
create policy assay_analysis_runs_no_client_delete on public.assay_analysis_runs
  for delete to authenticated using (false);
create policy assay_analysis_runs_environment_guard on public.assay_analysis_runs
  as restrictive for all to authenticated
  using (programme_id is null or private.programme_in_active_environment(organisation_id,programme_id))
  with check (programme_id is null or private.programme_in_active_environment(organisation_id,programme_id));

alter table public.dose_response_curves
  add constraint dose_response_curves_analysis_run_fk
  foreign key (analysis_run_id,organisation_id)
  references public.assay_analysis_runs(id,organisation_id) on delete set null (analysis_run_id);

create table if not exists public.assay_publication_exports (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  experiment_id uuid not null,
  analysis_run_id uuid,
  title text not null,
  export_version integer not null default 1 check (export_version>0),
  manifest jsonb not null default '{}'::jsonb,
  source_observation_ids uuid[] not null default '{}',
  checksum_sha256 text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (experiment_id,organisation_id)
    references public.experiments(id,organisation_id) on delete cascade,
  foreign key (programme_id,organisation_id)
    references public.programmes(id,organisation_id) on delete set null (programme_id),
  foreign key (analysis_run_id,organisation_id)
    references public.assay_analysis_runs(id,organisation_id) on delete set null (analysis_run_id)
);
create index if not exists assay_publication_exports_experiment_idx
  on public.assay_publication_exports(organisation_id,experiment_id,created_at desc);
alter table public.assay_publication_exports enable row level security;
create policy assay_publication_exports_member_read on public.assay_publication_exports
  for select to authenticated using (private.is_org_member(organisation_id));
create policy assay_publication_exports_researcher_insert on public.assay_publication_exports
  for insert to authenticated with check (created_by=(select auth.uid()) and private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy assay_publication_exports_no_client_update on public.assay_publication_exports
  for update to authenticated using (false) with check (false);
create policy assay_publication_exports_no_client_delete on public.assay_publication_exports
  for delete to authenticated using (false);
create policy assay_publication_exports_environment_guard on public.assay_publication_exports
  as restrictive for all to authenticated
  using (programme_id is null or private.programme_in_active_environment(organisation_id,programme_id))
  with check (programme_id is null or private.programme_in_active_environment(organisation_id,programme_id));

-- Immutable snapshots include new analysis and method entities.
alter table public.record_versions drop constraint if exists record_versions_entity_type_check;
alter table public.record_versions add constraint record_versions_entity_type_check
  check (entity_type in (
    'programmes','targets','compounds','evidence_sources','experiments','screening_jobs',
    'candidate_assessments','assay_results','evidence_relationships','vaccine_research_records',
    'immunoinformatics_analyses','diagnostic_research_records','programme_governance_charters',
    'programme_milestones','programme_reviews','stage_gate_decisions','disease_investigations',
    'biological_records','assay_method_versions','assay_analysis_runs','assay_observation_reviews',
    'assay_publication_exports','programme_research_tracks'
  ));
alter table public.record_versions add column if not exists workspace_mode text not null default 'live';
update public.record_versions rv
set workspace_mode=coalesce(
  rv.snapshot->>'workspace_mode',
  (select p.workspace_mode from public.programmes p where p.id=nullif(rv.snapshot->>'programme_id','')::uuid),
  'live'
);
drop policy if exists record_versions_environment_guard on public.record_versions;
create policy record_versions_environment_guard on public.record_versions
  as restrictive for all to authenticated
  using (workspace_mode=private.active_workspace_environment(organisation_id))
  with check (workspace_mode=private.active_workspace_environment(organisation_id));

alter table public.evidence_relationships drop constraint if exists evidence_relationships_source_type_check;
alter table public.evidence_relationships add constraint evidence_relationships_source_type_check
  check (source_type in ('programme','target','compound','evidence','experiment','assay_observation',
    'screen_job','candidate_assessment','stage_gate','vaccine_candidate','immunoinformatics_analysis',
    'diagnostic_research','disease_investigation','biological_record','assay_analysis_run'));
alter table public.evidence_relationships drop constraint if exists evidence_relationships_target_type_check;
alter table public.evidence_relationships add constraint evidence_relationships_target_type_check
  check (target_type in ('programme','target','compound','evidence','experiment','assay_observation',
    'screen_job','candidate_assessment','stage_gate','vaccine_candidate','immunoinformatics_analysis',
    'diagnostic_research','disease_investigation','biological_record','assay_analysis_run'));

comment on column public.programmes.workspace_mode is 'Separates synthetic training/demo programmes from live research. Enforced by restrictive RLS policies.';
comment on column public.assay_results.is_synthetic is 'True only for illustrative synthetic measurements; live workspace inserts are rejected.';
comment on table public.assay_observation_reviews is 'Append-only, reasoned include/exclude decisions; never overwrites submitted raw observations.';
comment on table public.assay_analysis_runs is 'Immutable analysis snapshots with exact source observation IDs, method version, normalization, controls, parameters and diagnostics.';
comment on table public.assay_publication_exports is 'Versioned publication export manifests tied to exact experiment, analysis and observation IDs.';
