-- Database-backed programme-scoped team assignments.
create table if not exists public.programme_memberships (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null,
 programme_id uuid not null,
 user_id uuid not null,
 programme_role text not null check(programme_role in ('programme_lead','supervisor','research_scientist','data_steward','external_reviewer','read_only')),
 created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 unique(programme_id,user_id),
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete cascade,
 foreign key(organisation_id,user_id) references public.organisation_memberships(organisation_id,user_id) on delete cascade
);
create index if not exists programme_memberships_org_programme_idx on public.programme_memberships(organisation_id,programme_id);
alter table public.programme_memberships enable row level security;
create policy programme_memberships_read on public.programme_memberships
 for select using(private.is_org_member(organisation_id));
create policy programme_memberships_insert on public.programme_memberships
 for insert with check(private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
create policy programme_memberships_update on public.programme_memberships
 for update using(private.has_org_role(organisation_id,array['owner','admin','principal_investigator']))
 with check(private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
create policy programme_memberships_delete on public.programme_memberships
 for delete using(private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
grant select,insert,update,delete on public.programme_memberships to authenticated;
