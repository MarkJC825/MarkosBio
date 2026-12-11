-- Evidence-backed target assessments and reproducible QSAR prediction provenance.
create table if not exists public.target_validation_assessments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  target_id uuid not null,
  assessment_status text not null check (assessment_status in ('preliminary','evidence_supported','insufficient_evidence')),
  evidence_score integer not null check (evidence_score between 0 and 100),
  confidence text not null check (confidence in ('low','moderate','high')),
  evidence_snapshot jsonb not null default '{}'::jsonb,
  limitations jsonb not null default '[]'::jsonb,
  method_version text not null,
  assessed_at timestamptz not null default now(),
  assessed_by uuid references auth.users(id) on delete set null,
  unique (id, organisation_id),
  foreign key (target_id, organisation_id) references public.targets(id, organisation_id) on delete cascade,
  foreign key (programme_id, organisation_id) references public.programmes(id, organisation_id) on delete set null (programme_id)
);
create index if not exists target_validation_assessments_target_idx
  on public.target_validation_assessments(organisation_id,target_id,assessed_at desc);
alter table public.target_validation_assessments enable row level security;
create policy target_validation_assessments_member_read on public.target_validation_assessments
  for select to authenticated using (private.is_org_member(organisation_id));
create policy target_validation_assessments_member_insert on public.target_validation_assessments
  for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
grant select, insert on public.target_validation_assessments to authenticated;

create table if not exists public.qsar_prediction_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  batch_run_id uuid not null,
  status text not null default 'running' check (status in ('running','completed','partial','failed')),
  method_version text not null,
  model_description text not null,
  input_count integer not null default 0 check (input_count between 0 and 100),
  predicted_count integer not null default 0 check (predicted_count between 0 and 100),
  skipped_count integer not null default 0 check (skipped_count between 0 and 100),
  source_snapshot jsonb not null default '{}'::jsonb,
  limitations jsonb not null default '[]'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (id, organisation_id),
  foreign key (batch_run_id, organisation_id) references public.batch_screening_runs(id, organisation_id) on delete cascade,
  foreign key (programme_id, organisation_id) references public.programmes(id, organisation_id) on delete set null (programme_id)
);
alter table public.batch_screening_results
  add column if not exists qsar_prediction_pic50 numeric,
  add column if not exists qsar_uncertainty_sd numeric,
  add column if not exists qsar_min_similarity numeric,
  add column if not exists qsar_analogue_count integer,
  add column if not exists qsar_endpoint text,
  add column if not exists qsar_method text,
  add column if not exists qsar_evidence_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists qsar_prediction_run_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conname='batch_results_qsar_run_same_org_fk') then
    alter table public.batch_screening_results
      add constraint batch_results_qsar_run_same_org_fk
      foreign key (qsar_prediction_run_id,organisation_id)
      references public.qsar_prediction_runs(id,organisation_id)
      on delete set null (qsar_prediction_run_id);
  end if;
end $$;
create index if not exists qsar_prediction_runs_batch_idx
  on public.qsar_prediction_runs(organisation_id,batch_run_id,created_at desc);
alter table public.qsar_prediction_runs enable row level security;
create policy qsar_prediction_runs_member_read on public.qsar_prediction_runs
  for select to authenticated using (private.is_org_member(organisation_id));
create policy qsar_prediction_runs_member_insert on public.qsar_prediction_runs
  for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy qsar_prediction_runs_member_update on public.qsar_prediction_runs
  for update to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
grant select, insert, update on public.qsar_prediction_runs to authenticated;
comment on table public.target_validation_assessments is
  'Versioned evidence triage reports. Scores summarize source coverage and do not establish biological validation.';
comment on table public.qsar_prediction_runs is
  'Reproducible exploratory nearest-analogue QSAR-like runs. Predictions are not measured activity or validated model output.';
