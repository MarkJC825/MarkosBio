-- Persist BLAST job lifecycle so polling updates one traceable assessment rather than inserting duplicates.
alter table public.target_validation_assessments
  add column if not exists external_job_id text,
  add column if not exists analysis_kind text,
  add column if not exists source_sequence_sha256 text,
  add column if not exists result_retrieved_at timestamptz;

alter table public.target_validation_assessments
  drop constraint if exists target_validation_assessments_analysis_kind_check;
alter table public.target_validation_assessments
  add constraint target_validation_assessments_analysis_kind_check
  check (analysis_kind is null or analysis_kind in ('uniprot_evidence','human_similarity','strain_similarity','multi_strain_conservation'));

alter table public.target_validation_assessments
  drop constraint if exists target_validation_assessments_source_sequence_sha256_check;
alter table public.target_validation_assessments
  add constraint target_validation_assessments_source_sequence_sha256_check
  check (source_sequence_sha256 is null or source_sequence_sha256 ~ '^[0-9a-f]{64}$');

create unique index if not exists target_validation_assessments_org_external_job_uq
  on public.target_validation_assessments(organisation_id,external_job_id)
  where external_job_id is not null;

comment on column public.target_validation_assessments.external_job_id is
  'NCBI BLAST Request ID for a submitted sequence-homology analysis. Submission is not a completed scientific result.';
comment on column public.target_validation_assessments.source_sequence_sha256 is
  'SHA-256 digest of the exact amino-acid query sequence submitted to NCBI.';
