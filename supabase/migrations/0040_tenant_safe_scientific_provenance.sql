-- 0040: enforce tenant identity on scientific provenance relationships.
--
-- These relationships previously referenced a globally unique record ID only.
-- RLS protects row visibility, but the database must also prevent a row in one
-- organisation from referencing a source record owned by another organisation.
--
-- Existing production data was checked before this migration was authored:
-- no orphaned or cross-organisation references were found in the four paths
-- corrected below. Keep the explicit preflight checks so drift is detected
-- rather than silently accepted on future environments.

do $$
begin
  if exists (
    select 1
    from public.scientific_candidates c
    join public.immunoinformatics_analyses a on a.id = c.source_analysis_id
    where c.source_analysis_id is not null
      and c.organisation_id <> a.organisation_id
  ) then
    raise exception 'Cannot enforce tenant-safe candidate analysis provenance: cross-organisation references exist';
  end if;

  if exists (
    select 1
    from public.scientific_candidates c
    join public.scientific_engine_jobs j on j.id = c.source_engine_job_id
    where c.source_engine_job_id is not null
      and c.organisation_id <> j.organisation_id
  ) then
    raise exception 'Cannot enforce tenant-safe candidate job provenance: cross-organisation references exist';
  end if;

  if exists (
    select 1
    from public.research_artifacts a
    join public.scientific_engine_jobs j on j.id = a.source_engine_job_id
    where a.source_engine_job_id is not null
      and a.organisation_id <> j.organisation_id
  ) then
    raise exception 'Cannot enforce tenant-safe artifact job provenance: cross-organisation references exist';
  end if;

  if exists (
    select 1
    from public.research_artifacts a
    join public.scientific_candidates c on c.id = a.source_candidate_id
    where a.source_candidate_id is not null
      and a.organisation_id <> c.organisation_id
  ) then
    raise exception 'Cannot enforce tenant-safe artifact candidate provenance: cross-organisation references exist';
  end if;
end;
$$;

-- Index the referencing columns in tenant-key order for FK checks and joins.
create index if not exists scientific_candidates_source_analysis_org_idx
  on public.scientific_candidates(source_analysis_id, organisation_id)
  where source_analysis_id is not null;

create index if not exists scientific_candidates_source_engine_job_org_idx
  on public.scientific_candidates(source_engine_job_id, organisation_id)
  where source_engine_job_id is not null;

create index if not exists research_artifacts_source_engine_job_org_idx
  on public.research_artifacts(source_engine_job_id, organisation_id)
  where source_engine_job_id is not null;

create index if not exists research_artifacts_source_candidate_org_idx
  on public.research_artifacts(source_candidate_id, organisation_id)
  where source_candidate_id is not null;

-- Replace globally-scoped foreign keys with tenant-aware composite keys.
alter table public.scientific_candidates
  drop constraint if exists scientific_candidates_source_analysis_id_fkey,
  drop constraint if exists scientific_candidates_source_engine_job_id_fkey;

alter table public.scientific_candidates
  add constraint scientific_candidates_source_analysis_same_org_fk
    foreign key (source_analysis_id, organisation_id)
    references public.immunoinformatics_analyses(id, organisation_id)
    on delete set null (source_analysis_id)
    not valid,
  add constraint scientific_candidates_source_engine_job_same_org_fk
    foreign key (source_engine_job_id, organisation_id)
    references public.scientific_engine_jobs(id, organisation_id)
    on delete set null (source_engine_job_id)
    not valid;

alter table public.research_artifacts
  drop constraint if exists research_artifacts_source_engine_job_id_fkey,
  drop constraint if exists research_artifacts_source_candidate_id_fkey;

alter table public.research_artifacts
  add constraint research_artifacts_source_engine_job_same_org_fk
    foreign key (source_engine_job_id, organisation_id)
    references public.scientific_engine_jobs(id, organisation_id)
    on delete set null (source_engine_job_id)
    not valid,
  add constraint research_artifacts_source_candidate_same_org_fk
    foreign key (source_candidate_id, organisation_id)
    references public.scientific_candidates(id, organisation_id)
    on delete set null (source_candidate_id)
    not valid;

-- Validate historical rows after installing the constraints for new writes.
alter table public.scientific_candidates
  validate constraint scientific_candidates_source_analysis_same_org_fk;
alter table public.scientific_candidates
  validate constraint scientific_candidates_source_engine_job_same_org_fk;
alter table public.research_artifacts
  validate constraint research_artifacts_source_engine_job_same_org_fk;
alter table public.research_artifacts
  validate constraint research_artifacts_source_candidate_same_org_fk;

comment on constraint scientific_candidates_source_analysis_same_org_fk
  on public.scientific_candidates is
  'A candidate may only cite an immunoinformatics analysis owned by the same organisation.';
comment on constraint scientific_candidates_source_engine_job_same_org_fk
  on public.scientific_candidates is
  'A candidate may only cite a scientific engine job owned by the same organisation.';
comment on constraint research_artifacts_source_engine_job_same_org_fk
  on public.research_artifacts is
  'An artefact may only cite a scientific engine job owned by the same organisation.';
comment on constraint research_artifacts_source_candidate_same_org_fk
  on public.research_artifacts is
  'An artefact may only cite a scientific candidate owned by the same organisation.';
