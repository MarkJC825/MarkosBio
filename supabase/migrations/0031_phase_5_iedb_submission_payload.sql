-- Preserve the external submission response separately from the retrieved result.
alter table public.immunoinformatics_analyses
  add column if not exists submission_payload jsonb not null default '{}'::jsonb;
comment on column public.immunoinformatics_analyses.submission_payload is
  'Immutable copy of the external prediction submission response; separate from the retrieved prediction_result payload.';
