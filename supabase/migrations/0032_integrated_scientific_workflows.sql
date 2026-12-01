-- Phase 6: shared scientific jobs, candidate decisions and connected artefacts.
-- All records are organisation-scoped. External engines remain independently deployed.

create table if not exists public.scientific_engine_jobs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  engine_key text not null check (engine_key in (
    'iedb_mhc','alphafold_retrieval','protein_structure_prediction',
    'autodock_vina','ligand_preparation','molecular_dynamics',
    'epitope_assessment','population_coverage','other'
  )),
  status text not null default 'queued' check (status in (
    'queued','submitted','running','succeeded','failed','cancelled','review_required'
  )),
  external_job_id text,
  input_snapshot jsonb not null default '{}'::jsonb,
  input_sha256 text,
  parameters jsonb not null default '{}'::jsonb,
  engine_version text,
  output_metadata jsonb not null default '{}'::jsonb,
  output_files jsonb not null default '[]'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  failure_reason text,
  submitted_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (programme_id, organisation_id)
    references public.programmes(id, organisation_id) on delete set null (programme_id)
);
create index if not exists scientific_engine_jobs_org_status_created_idx
  on public.scientific_engine_jobs(organisation_id,status,created_at desc);
create index if not exists scientific_engine_jobs_org_programme_idx
  on public.scientific_engine_jobs(organisation_id,programme_id,created_at desc);
alter table public.scientific_engine_jobs enable row level security;
create policy scientific_engine_jobs_member_read on public.scientific_engine_jobs
  for select using (private.is_org_member(organisation_id));
create policy scientific_engine_jobs_researcher_insert on public.scientific_engine_jobs
  for insert with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy scientific_engine_jobs_researcher_update on public.scientific_engine_jobs
  for update using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy scientific_engine_jobs_admin_delete on public.scientific_engine_jobs
  for delete using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
drop trigger if exists scientific_engine_jobs_set_updated_at on public.scientific_engine_jobs;
create trigger scientific_engine_jobs_set_updated_at before update on public.scientific_engine_jobs
  for each row execute function public.set_updated_at();

create table if not exists public.scientific_candidates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  source_analysis_id uuid references public.immunoinformatics_analyses(id) on delete set null,
  source_engine_job_id uuid references public.scientific_engine_jobs(id) on delete set null,
  candidate_type text not null check (candidate_type in (
    'mhc_i_peptide','mhc_ii_peptide','b_cell_epitope','protein_antigen',
    'small_molecule','protein_target','diagnostic_biomarker','other'
  )),
  candidate_key text not null,
  label text not null,
  sequence text,
  hla_allele text,
  percentile_rank numeric,
  prediction_score numeric,
  prioritisation_method text not null,
  prioritisation_explanation text not null,
  evidence_class text not null default 'computational_hypothesis' check (evidence_class in (
    'computational_hypothesis','literature_supported','experimentally_observed',
    'independently_replicated','unassessed'
  )),
  review_status text not null default 'pending' check (review_status in (
    'pending','under_review','accepted_for_followup','deferred','rejected'
  )),
  reviewer_id uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_rationale text,
  source_snapshot jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,organisation_id),
  unique (organisation_id,source_analysis_id,candidate_key),
  foreign key (programme_id,organisation_id)
    references public.programmes(id,organisation_id) on delete set null (programme_id)
);
create index if not exists scientific_candidates_org_programme_idx
  on public.scientific_candidates(organisation_id,programme_id,created_at desc);
create index if not exists scientific_candidates_org_rank_idx
  on public.scientific_candidates(organisation_id,percentile_rank asc)
  where percentile_rank is not null;
alter table public.scientific_candidates enable row level security;
create policy scientific_candidates_member_read on public.scientific_candidates
  for select using (private.is_org_member(organisation_id));
create policy scientific_candidates_researcher_insert on public.scientific_candidates
  for insert with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy scientific_candidates_reviewer_update on public.scientific_candidates
  for update using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher','reviewer']))
  with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher','reviewer']));
create policy scientific_candidates_admin_delete on public.scientific_candidates
  for delete using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
drop trigger if exists scientific_candidates_set_updated_at on public.scientific_candidates;
create trigger scientific_candidates_set_updated_at before update on public.scientific_candidates
  for each row execute function public.set_updated_at();

create table if not exists public.research_artifacts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  artifact_type text not null check (artifact_type in (
    'protein_structure','docking_pose','md_trajectory','md_analysis',
    'epitope_shortlist','candidate_report','experimental_dataset',
    'protocol','assay_output','other'
  )),
  label text not null,
  description text,
  source_engine_job_id uuid references public.scientific_engine_jobs(id) on delete set null,
  source_candidate_id uuid references public.scientific_candidates(id) on delete set null,
  storage_path text,
  checksum_sha256 text,
  mime_type text,
  file_size_bytes bigint check (file_size_bytes is null or file_size_bytes >= 0),
  provenance jsonb not null default '{}'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id,organisation_id),
  foreign key (programme_id,organisation_id)
    references public.programmes(id,organisation_id) on delete set null (programme_id)
);
create index if not exists research_artifacts_org_programme_idx
  on public.research_artifacts(organisation_id,programme_id,created_at desc);
alter table public.research_artifacts enable row level security;
create policy research_artifacts_member_read on public.research_artifacts
  for select using (private.is_org_member(organisation_id));
create policy research_artifacts_researcher_insert on public.research_artifacts
  for insert with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy research_artifacts_researcher_update on public.research_artifacts
  for update using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy research_artifacts_admin_delete on public.research_artifacts
  for delete using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));

create table if not exists public.research_artifact_links (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  source_artifact_id uuid not null,
  target_artifact_id uuid not null,
  relationship text not null check (relationship in (
    'derived_from','supports','contradicts','validates','supersedes','uses_as_input','compared_with'
  )),
  rationale text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (source_artifact_id <> target_artifact_id),
  foreign key (programme_id,organisation_id)
    references public.programmes(id,organisation_id) on delete set null (programme_id),
  foreign key (source_artifact_id,organisation_id)
    references public.research_artifacts(id,organisation_id) on delete cascade,
  foreign key (target_artifact_id,organisation_id)
    references public.research_artifacts(id,organisation_id) on delete cascade
);
create index if not exists research_artifact_links_org_programme_idx
  on public.research_artifact_links(organisation_id,programme_id,created_at desc);
alter table public.research_artifact_links enable row level security;
create policy research_artifact_links_member_read on public.research_artifact_links
  for select using (private.is_org_member(organisation_id));
create policy research_artifact_links_researcher_insert on public.research_artifact_links
  for insert with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy research_artifact_links_researcher_update on public.research_artifact_links
  for update using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy research_artifact_links_admin_delete on public.research_artifact_links
  for delete using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));

alter table public.experiments
  add column if not exists sample_manifest jsonb not null default '[]'::jsonb,
  add column if not exists quality_control jsonb not null default '{}'::jsonb,
  add column if not exists instrument_metadata jsonb not null default '{}'::jsonb,
  add column if not exists ethics_approval_reference text,
  add column if not exists biosafety_approval_reference text,
  add column if not exists reviewer_status text not null default 'not_reviewed'
    check (reviewer_status in ('not_reviewed','in_review','accepted','changes_requested','rejected')),
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz;
comment on table public.scientific_engine_jobs is
  'Organisation-scoped scientific execution ledger. A job record does not imply that an external engine is deployed or that an output is scientifically validated.';
comment on table public.scientific_candidates is
  'Prioritised scientific hypotheses with explicit provenance and researcher review; computational ranking is not proof of immunogenicity, efficacy or safety.';
comment on table public.research_artifacts is
  'Programme-linked scientific output files and metadata, with checksums and engine provenance.';
comment on column public.experiments.sample_manifest is
  'Coded sample and batch metadata only. Do not store direct patient identifiers in this development workspace.';
