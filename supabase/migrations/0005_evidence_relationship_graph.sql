create table if not exists public.record_versions (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 entity_type text not null check (entity_type in ('programmes','targets','compounds','evidence_sources','experiments','screening_jobs','candidate_assessments','assay_results')),
 entity_id uuid not null,
 version_number integer not null check (version_number > 0),
 operation text not null check (operation in ('insert','update','delete')),
 snapshot jsonb not null,
 changed_by uuid null references auth.users(id) on delete set null,
 changed_at timestamptz not null default now(),
 unique (organisation_id,entity_type,entity_id,version_number)
);
create table if not exists public.evidence_relationships (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid null references public.programmes(id) on delete set null,
 source_type text not null check (source_type in ('programme','target','compound','evidence','experiment','assay_observation','screen_job','candidate_assessment','stage_gate')),
 source_id uuid not null,
 source_version_id uuid null references public.record_versions(id) on delete set null,
 target_type text not null check (target_type in ('programme','target','compound','evidence','experiment','assay_observation','screen_job','candidate_assessment','stage_gate')),
 target_id uuid not null,
 target_version_id uuid null references public.record_versions(id) on delete set null,
 relationship text not null check (relationship in ('supports','contradicts','derived_from','measured_in','tests_target','screens_against','identified_in','same_as','supersedes','context_for','associated_with')),
 confidence text not null default 'unassessed' check (confidence in ('unassessed','low','moderate','high')),
 rationale text not null default '',
 source_reference text null,
 created_by uuid null references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 check (source_type <> target_type or source_id <> target_id),
 unique (organisation_id,source_type,source_id,target_type,target_id,relationship)
);
create index if not exists evidence_relationships_org_programme_idx on public.evidence_relationships(organisation_id,programme_id,created_at desc);
create index if not exists evidence_relationships_source_idx on public.evidence_relationships(organisation_id,source_type,source_id);
create index if not exists evidence_relationships_target_idx on public.evidence_relationships(organisation_id,target_type,target_id);
alter table public.evidence_relationships enable row level security;
create policy evidence_relationships_member_read on public.evidence_relationships for select to authenticated using (private.is_org_member(organisation_id));
create policy evidence_relationships_member_insert on public.evidence_relationships for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy evidence_relationships_member_update on public.evidence_relationships for update to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher'])) with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy evidence_relationships_member_delete on public.evidence_relationships for delete to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
