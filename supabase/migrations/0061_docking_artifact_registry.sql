-- Durable files and manifests for reproducible molecular docking runs.
alter table public.screening_jobs
  add column if not exists artifact_manifest jsonb not null default '{}'::jsonb;

create index if not exists screening_jobs_docking_history_idx
  on public.screening_jobs (organisation_id, programme_id, created_at desc)
  where method = 'molecular_docking';

comment on column public.screening_jobs.artifact_manifest is
  'Private Storage paths, SHA-256 checksums, byte sizes and media types for reproducible docking inputs and outputs.';
