-- Persist programme-level governance and stage-gate records in the MARKOS BIO tenant boundary.
create table if not exists public.programme_governance_charters (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid not null,
 programme_lead_id uuid references auth.users(id) on delete set null,
 supervisor_id uuid references auth.users(id) on delete set null,
 review_cadence_days integer not null default 90 check(review_cadence_days between 1 and 3650),
 next_review_date date,
 charter text not null default '',
 success_criteria text not null default '',
 gate_criteria text not null default '',
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(programme_id),
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete cascade
);
create table if not exists public.programme_milestones (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid not null,
 title text not null check(length(trim(title)) between 2 and 200),
 description text not null default '',
 owner_id uuid references auth.users(id) on delete set null,
 due_date date,
 status text not null default 'planned' check(status in ('planned','in_progress','blocked','completed','cancelled')),
 completion_note text not null default '',
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete cascade
);
create table if not exists public.programme_reviews (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid not null,
 reviewer_id uuid references auth.users(id) on delete set null,
 review_date date not null default current_date,
 review_type text not null check(review_type in ('scheduled','stage_gate','exception')),
 decision text not null check(decision in ('continue','continue_with_actions','hold','close')),
 rationale text not null check(length(trim(rationale))>=5),
 actions text not null default '',
 next_review_date date,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete cascade
);
create table if not exists public.stage_gate_decisions (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid not null,
 from_stage text not null,
 to_stage text not null,
 status text not null default 'pending' check(status in ('pending','approved','held','rejected')),
 reviewer_id uuid references auth.users(id) on delete set null,
 decision_rationale text not null default '',
 conditions text not null default '',
 submitted_version_reference jsonb not null default '{}'::jsonb,
 decided_at timestamptz,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete cascade
);
create index if not exists programme_milestones_org_programme_idx on public.programme_milestones(organisation_id,programme_id,due_date);
create index if not exists programme_reviews_org_programme_idx on public.programme_reviews(organisation_id,programme_id,review_date desc);
create index if not exists stage_gate_decisions_org_programme_idx on public.stage_gate_decisions(organisation_id,programme_id,created_at desc);
create index if not exists programme_governance_org_programme_idx on public.programme_governance_charters(organisation_id,programme_id);

do $$
declare t text;
begin
 foreach t in array array['programme_governance_charters','programme_milestones','programme_reviews','stage_gate_decisions'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy %I on public.%I for select using(private.is_org_member(organisation_id))',t||'_member_read',t);
  execute format('create policy %I on public.%I for insert with check(private.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'',''researcher'']))',t||'_researcher_insert',t);
  execute format('create policy %I on public.%I for update using(private.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator''])) with check(private.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'']))',t||'_reviewer_update',t);
  execute format('create policy %I on public.%I for delete using(private.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'']))',t||'_admin_delete',t);
  execute format('drop trigger if exists capture_version_%I on public.%I',t,t);
  execute format('create trigger capture_version_%I after insert or update or delete on public.%I for each row execute function private.capture_record_version()',t,t);
  execute format('drop trigger if exists audit_%I_changes on public.%I',t,t);
  execute format('create trigger audit_%I_changes after insert or update or delete on public.%I for each row execute function private.capture_research_audit_event()',t,t);
 end loop;
end $$;
alter table public.record_versions drop constraint if exists record_versions_entity_type_check;
alter table public.record_versions add constraint record_versions_entity_type_check
 check(entity_type in ('programmes','targets','compounds','evidence_sources','experiments','screening_jobs','candidate_assessments','assay_results','evidence_relationships','vaccine_research_records','immunoinformatics_analyses','diagnostic_research_records','programme_governance_charters','programme_milestones','programme_reviews','stage_gate_decisions'));
