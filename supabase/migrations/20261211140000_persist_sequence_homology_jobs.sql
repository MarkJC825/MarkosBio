-- Persist sequence-homology job identifiers and immutable result snapshots for repeatable biological validation.
alter table public.target_validation_assessments
  add column if not exists source_sequence_sha256 text,
  add column if not exists external_job_id text,
  add column if not exists analysis_kind text,
  add column if not exists result_retrieved_at timestamptz;

alter table public.target_validation_assessments
  drop constraint if exists target_validation_assessments_analysis_kind_check;
alter table public.target_validation_assessments
  add constraint target_validation_assessments_analysis_kind_check
  check (analysis_kind is null or analysis_kind in ('uniprot_evidence','human_similarity','strain_similarity','multi_strain_conservation'));

create index if not exists target_validation_assessments_external_job_idx
  on public.target_validation_assessments(organisation_id,external_job_id)
  where external_job_id is not null;

create index if not exists immunoinformatics_analyses_external_result_idx
  on public.immunoinformatics_analyses(organisation_id,external_result_id)
  where external_result_id is not null;

comment on column public.target_validation_assessments.external_job_id is
  'External sequence-alignment job identifier, e.g. NCBI BLAST RID; never treat job submission as completed analysis.';
comment on column public.target_validation_assessments.source_sequence_sha256 is
  'SHA-256 of the exact input protein sequence used for the assessment.';
