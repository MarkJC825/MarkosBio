-- Phase 5: connect the flagship synthetic scenario to the shared programme,
-- evidence, provenance, audit, versioning and review architecture.

alter table public.programmes
  add column if not exists scenario_key text;
create unique index if not exists programmes_org_scenario_key_uidx
  on public.programmes (organisation_id, scenario_key) where scenario_key is not null;

alter table public.disease_investigations
  add column if not exists scenario_key text;
create unique index if not exists disease_investigations_org_scenario_key_uidx
  on public.disease_investigations (organisation_id, scenario_key) where scenario_key is not null;

alter table public.disease_investigations
  add column if not exists programme_id uuid;

alter table public.biological_records
  add column if not exists programme_id uuid;

alter table public.disease_investigations
  drop constraint if exists disease_investigations_programme_id_organisation_id_fkey,
  add constraint disease_investigations_programme_id_organisation_id_fkey
    foreign key (programme_id, organisation_id)
    references public.programmes(id, organisation_id)
    on delete set null (programme_id);

alter table public.biological_records
  drop constraint if exists biological_records_programme_id_organisation_id_fkey,
  add constraint biological_records_programme_id_organisation_id_fkey
    foreign key (programme_id, organisation_id)
    references public.programmes(id, organisation_id)
    on delete set null (programme_id);

create index if not exists disease_investigations_org_programme_idx
  on public.disease_investigations (organisation_id, programme_id, updated_at desc);
create index if not exists biological_records_org_programme_idx
  on public.biological_records (organisation_id, programme_id, created_at desc);

-- Persist review state separately from the external engine's execution state.
alter table public.immunoinformatics_analyses
  add column if not exists submission_payload jsonb not null default '{}'::jsonb,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists review_status text not null default 'not_reviewed',
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz;

alter table public.immunoinformatics_analyses
  drop constraint if exists immunoinformatics_review_status_check,
  add constraint immunoinformatics_review_status_check
    check (review_status in ('not_reviewed', 'reviewed', 'rejected'));

create index if not exists immunoinformatics_org_programme_status_idx
  on public.immunoinformatics_analyses (organisation_id, programme_id, result_status, created_at desc);
create unique index if not exists immunoinformatics_org_external_result_uidx
  on public.immunoinformatics_analyses (organisation_id, external_result_id)
  where external_result_id is not null;

drop trigger if exists immunoinformatics_analyses_set_updated_at on public.immunoinformatics_analyses;
create trigger immunoinformatics_analyses_set_updated_at
  before update on public.immunoinformatics_analyses
  for each row execute function public.set_updated_at();

-- Make programme links tenant-safe on the polymorphic evidence graph.
alter table public.evidence_relationships
  drop constraint if exists evidence_relationships_programme_id_fkey,
  add constraint evidence_relationships_programme_id_organisation_id_fkey
    foreign key (programme_id, organisation_id)
    references public.programmes(id, organisation_id)
    on delete set null (programme_id);

alter table public.evidence_relationships
  drop constraint if exists evidence_relationships_source_type_check,
  add constraint evidence_relationships_source_type_check
    check (source_type in (
      'programme','target','compound','evidence','experiment','assay_observation',
      'screen_job','candidate_assessment','stage_gate','vaccine_candidate',
      'immunoinformatics_analysis','diagnostic_research',
      'disease_investigation','biological_record'
    ));

alter table public.evidence_relationships
  drop constraint if exists evidence_relationships_target_type_check,
  add constraint evidence_relationships_target_type_check
    check (target_type in (
      'programme','target','compound','evidence','experiment','assay_observation',
      'screen_job','candidate_assessment','stage_gate','vaccine_candidate',
      'immunoinformatics_analysis','diagnostic_research',
      'disease_investigation','biological_record'
    ));

-- Include core Phase 5 records in immutable version snapshots.
alter table public.record_versions
  drop constraint if exists record_versions_entity_type_check,
  add constraint record_versions_entity_type_check
    check (entity_type in (
      'programmes','targets','compounds','evidence_sources','experiments',
      'screening_jobs','candidate_assessments','assay_results',
      'evidence_relationships','vaccine_research_records',
      'immunoinformatics_analyses','diagnostic_research_records',
      'programme_governance_charters','programme_milestones',
      'programme_reviews','stage_gate_decisions',
      'disease_investigations','biological_records'
    ));

do $$
declare t text;
begin
  foreach t in array array['disease_investigations','biological_records'] loop
    execute format('drop trigger if exists capture_version_%I on public.%I', t, t);
    execute format(
      'create trigger capture_version_%I after insert or update or delete on public.%I for each row execute function private.capture_record_version()',
      t, t
    );
    execute format('drop trigger if exists audit_%I_changes on public.%I', t, t);
    execute format(
      'create trigger audit_%I_changes after insert or update or delete on public.%I for each row execute function private.capture_research_audit_event()',
      t, t
    );
  end loop;
end $$;

comment on column public.disease_investigations.programme_id is
  'Owning research programme for this investigation; tenant-safe composite foreign key.';
comment on column public.biological_records.programme_id is
  'Owning research programme for this biological record; tenant-safe composite foreign key.';
comment on column public.immunoinformatics_analyses.result_status is
  'External engine lifecycle status; distinct from researcher review_status.';
comment on column public.immunoinformatics_analyses.review_status is
  'Human review state; does not imply biological validation or experimental confirmation.';
