-- Phase 3: reproducible therapeutic screening inputs and execution provenance.
-- Frozen library versions preserve the exact compound set used by a screening job.

create table if not exists public.compound_libraries (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  name text not null check (length(trim(name)) between 2 and 180),
  description text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (programme_id, organisation_id)
    references public.programmes(id, organisation_id) on delete set null (programme_id)
);

create table if not exists public.compound_library_members (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  library_id uuid not null,
  compound_id uuid not null,
  rationale text,
  added_by uuid references auth.users(id) on delete set null,
  added_at timestamptz not null default now(),
  unique (library_id, compound_id),
  foreign key (library_id, organisation_id)
    references public.compound_libraries(id, organisation_id) on delete cascade,
  foreign key (compound_id, organisation_id)
    references public.compounds(id, organisation_id) on delete cascade
);

create table if not exists public.compound_library_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  library_id uuid not null,
  version_number integer not null check (version_number > 0),
  compound_count integer not null check (compound_count >= 0),
  compound_ids uuid[] not null default '{}',
  compounds_snapshot jsonb not null default '[]'::jsonb,
  input_checksum_sha256 text not null check (input_checksum_sha256 ~ '^[0-9a-f]{64}$'),
  version_notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (library_id, version_number),
  unique (id, organisation_id),
  foreign key (library_id, organisation_id)
    references public.compound_libraries(id, organisation_id) on delete cascade
);

alter table public.screening_jobs
  add column if not exists library_version_id uuid,
  add column if not exists input_compound_ids uuid[] not null default '{}',
  add column if not exists input_compounds_snapshot jsonb not null default '[]'::jsonb,
  add column if not exists execution_engine text,
  add column if not exists execution_engine_version text,
  add column if not exists execution_output jsonb,
  add column if not exists receptor_sha256 text,
  add column if not exists ligand_sha256 text,
  add column if not exists random_seed integer;

alter table public.screening_jobs
  add constraint screening_jobs_library_version_same_org_fk
  foreign key (library_version_id, organisation_id)
  references public.compound_library_versions(id, organisation_id)
  on delete set null (library_version_id);

alter table public.screening_results
  add column if not exists result_metadata jsonb not null default '{}'::jsonb,
  add column if not exists pose_sha256 text,
  add column if not exists result_index integer;

create index if not exists compound_libraries_org_programme_idx
  on public.compound_libraries(organisation_id, programme_id);
create index if not exists compound_library_members_org_library_idx
  on public.compound_library_members(organisation_id, library_id);
create index if not exists compound_library_versions_org_library_idx
  on public.compound_library_versions(organisation_id, library_id, version_number desc);
create index if not exists screening_jobs_org_status_created_idx
  on public.screening_jobs(organisation_id, status, created_at desc);
create index if not exists screening_results_org_job_rank_idx
  on public.screening_results(organisation_id, screening_job_id, rank);

alter table public.compound_libraries enable row level security;
alter table public.compound_library_members enable row level security;
alter table public.compound_library_versions enable row level security;

create policy compound_libraries_member_read on public.compound_libraries
  for select using (public.is_org_member(organisation_id));
create policy compound_libraries_member_insert on public.compound_libraries
  for insert with check (public.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy compound_libraries_member_update on public.compound_libraries
  for update using (public.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (public.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy compound_libraries_member_delete on public.compound_libraries
  for delete using (public.has_org_role(organisation_id,array['owner','admin','principal_investigator']));

create policy compound_library_members_member_read on public.compound_library_members
  for select using (public.is_org_member(organisation_id));
create policy compound_library_members_member_insert on public.compound_library_members
  for insert with check (public.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy compound_library_members_member_update on public.compound_library_members
  for update using (public.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (public.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy compound_library_members_member_delete on public.compound_library_members
  for delete using (public.has_org_role(organisation_id,array['owner','admin','principal_investigator']));

create policy compound_library_versions_member_read on public.compound_library_versions
  for select using (public.is_org_member(organisation_id));
create policy compound_library_versions_member_insert on public.compound_library_versions
  for insert with check (public.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy compound_library_versions_member_update on public.compound_library_versions
  for update using (public.has_org_role(organisation_id,array['owner','admin','principal_investigator']))
  with check (public.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
create policy compound_library_versions_member_delete on public.compound_library_versions
  for delete using (public.has_org_role(organisation_id,array['owner','admin','principal_investigator']));

drop trigger if exists compound_libraries_set_updated_at on public.compound_libraries;
create trigger compound_libraries_set_updated_at before update on public.compound_libraries
  for each row execute function public.set_updated_at();

comment on table public.compound_library_versions is
  'Immutable snapshots of the exact compound input set used for reproducible computational screening.';
comment on column public.screening_jobs.input_compounds_snapshot is
  'Frozen compound identifiers and chemical representations at execution time; never infer current library membership.';
comment on column public.screening_jobs.execution_output is
  'Structured computational output and provenance. A completed job records a calculation, not experimental validation.';
