-- Disease Intelligence: organisation-scoped investigation records.
-- Applied to the dedicated MARKOS BIO Supabase project.
create table public.disease_investigations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 240),
  disease text not null check (length(trim(disease)) between 2 and 240),
  pathogen text,
  pathogen_type text not null default 'unknown' check (pathogen_type in ('unknown','virus','bacterium','parasite','fungus','prion','other')),
  geographic_scope text,
  population text,
  research_question text,
  evidence_summary text,
  source_references text,
  confidence text not null default 'unassessed' check (confidence in ('unassessed','low','moderate','high')),
  priority text not null default 'routine' check (priority in ('routine','elevated','high','critical')),
  status text not null default 'proposed' check (status in ('proposed','under_review','active','closed')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id)
);
create index disease_investigations_org_updated_idx on public.disease_investigations (organisation_id, updated_at desc);
create index disease_investigations_org_priority_idx on public.disease_investigations (organisation_id, priority, status);
alter table public.disease_investigations enable row level security;
create policy disease_investigations_member_read on public.disease_investigations for select to authenticated using (private.is_org_member(organisation_id));
create policy disease_investigations_member_insert on public.disease_investigations for insert to authenticated with check (private.has_org_role(organisation_id, array['owner','admin','principal_investigator','researcher']));
create policy disease_investigations_member_update on public.disease_investigations for update to authenticated using (private.has_org_role(organisation_id, array['owner','admin','principal_investigator','researcher'])) with check (private.has_org_role(organisation_id, array['owner','admin','principal_investigator','researcher']));
create policy disease_investigations_member_delete on public.disease_investigations for delete to authenticated using (private.has_org_role(organisation_id, array['owner','admin','principal_investigator']));
create trigger disease_investigations_set_updated_at before update on public.disease_investigations for each row execute function public.set_updated_at();
grant select, insert, update, delete on public.disease_investigations to authenticated;
