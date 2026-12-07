alter table public.screening_jobs
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users(id) on delete set null;

create index if not exists screening_jobs_docking_archived_history_idx
  on public.screening_jobs (organisation_id, created_at desc)
  where method = 'molecular_docking' and archived_at is not null;

comment on column public.screening_jobs.archived_at is
  'When a docking run was hidden from the active history; archived runs remain recoverable.';
