alter table public.vaccine_research_records
  add column if not exists construct_platform text,
  add column if not exists expression_system text,
  add column if not exists delivery_route text,
  add column if not exists adjuvant_rationale text,
  add column if not exists antigen_sequence_sha256 text;

alter table public.immunoinformatics_analyses
  add column if not exists external_pipeline_id text,
  add column if not exists external_result_id text,
  add column if not exists tool_parameters jsonb not null default '{}'::jsonb,
  add column if not exists result_status text not null default 'recorded',
  add column if not exists input_sequence_sha256 text,
  add column if not exists result_retrieved_at timestamptz;

alter table public.diagnostic_research_records
  add column if not exists analytical_study_design text,
  add column if not exists analytical_sample_count integer,
  add column if not exists reference_method text,
  add column if not exists confidence_interval text,
  add column if not exists clinical_sensitivity numeric,
  add column if not exists clinical_specificity numeric,
  add column if not exists clinical_sample_count integer,
  add column if not exists clinical_validation_reference text;

alter table public.diagnostic_research_records
  drop constraint if exists diagnostic_research_analytical_sample_count_check,
  add constraint diagnostic_research_analytical_sample_count_check check (analytical_sample_count is null or analytical_sample_count >= 0),
  drop constraint if exists diagnostic_research_clinical_sample_count_check,
  add constraint diagnostic_research_clinical_sample_count_check check (clinical_sample_count is null or clinical_sample_count >= 0),
  drop constraint if exists diagnostic_research_clinical_sensitivity_check,
  add constraint diagnostic_research_clinical_sensitivity_check check (clinical_sensitivity is null or clinical_sensitivity between 0 and 100),
  drop constraint if exists diagnostic_research_clinical_specificity_check,
  add constraint diagnostic_research_clinical_specificity_check check (clinical_specificity is null or clinical_specificity between 0 and 100);

alter table public.immunoinformatics_analyses
  drop constraint if exists immunoinformatics_result_status_check,
  add constraint immunoinformatics_result_status_check check (result_status in ('submitted','running','done','error','recorded','not_applicable'));

alter table public.vaccine_research_records
  drop constraint if exists vaccine_antigen_sequence_sha256_check,
  add constraint vaccine_antigen_sequence_sha256_check check (antigen_sequence_sha256 is null or antigen_sequence_sha256 ~ '^[0-9a-f]{64}$');

alter table public.immunoinformatics_analyses
  drop constraint if exists immunoinformatics_input_sequence_sha256_check,
  add constraint immunoinformatics_input_sequence_sha256_check check (input_sequence_sha256 is null or input_sequence_sha256 ~ '^[0-9a-f]{64}$');
