-- Persist the target/receptor sequence-compatibility assessment with every docking run.
-- The API already writes this provenance snapshot; the production table was missing it.
alter table public.screening_jobs
  add column if not exists target_structure_compatibility jsonb;

comment on column public.screening_jobs.target_structure_compatibility is
  'Sequence-based compatibility assessment between the registered biological target and the receptor structure used for docking. Preserves the exact assessment returned before execution.';
