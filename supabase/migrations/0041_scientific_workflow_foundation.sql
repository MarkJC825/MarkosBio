-- 0041: versioned scientific workflow definitions and persisted workflow instances.
--
-- Workflow templates are immutable, global scientific definitions. Instances
-- copy the selected definition so future template releases cannot rewrite the
-- scientific history of a running project. Project/instance/step/event records
-- are organisation-scoped and protected by RLS and tenant-aware foreign keys.

create table public.scientific_workflow_templates (
  id uuid primary key default gen_random_uuid(),
  workflow_key text not null,
  version integer not null check (version > 0),
  discipline text not null check (discipline in (
    'biological_intelligence','immunoinformatics','cheminformatics',
    'structural_bioinformatics','molecular_modelling','therapeutic_discovery',
    'vaccine_research','diagnostic_research','experimental_research','cross_disciplinary'
  )),
  title text not null check (length(trim(title)) between 2 and 160),
  objective text not null check (length(trim(objective)) between 2 and 1200),
  description text not null default '',
  definition jsonb not null,
  definition_sha256 text not null check (definition_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'published' check (status in ('draft','published','deprecated')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workflow_key, version),
  check (jsonb_typeof(definition) = 'object'),
  check (jsonb_typeof(definition->'steps') = 'array'),
  check (jsonb_array_length(definition->'steps') > 0),
  check (status <> 'published' or published_at is not null)
);
create index scientific_workflow_templates_discipline_status_idx
  on public.scientific_workflow_templates(discipline,status,workflow_key,version desc);
alter table public.scientific_workflow_templates enable row level security;
create policy scientific_workflow_templates_authenticated_read
  on public.scientific_workflow_templates for select to authenticated using (true);
grant select on public.scientific_workflow_templates to authenticated;

create table public.research_projects (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  disease_investigation_id uuid,
  title text not null check (length(trim(title)) between 2 and 240),
  objective text not null check (length(trim(objective)) between 2 and 1200),
  research_question text,
  entry_entity_type text check (entry_entity_type is null or entry_entity_type in (
    'disease_investigation','organism','gene','protein','target','antigen','epitope',
    'compound','biomarker','structure','assay','dataset','other'
  )),
  entry_entity_id uuid,
  status text not null default 'active' check (status in ('draft','active','paused','completed','archived')),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,organisation_id),
  foreign key (programme_id,organisation_id)
    references public.programmes(id,organisation_id) on delete set null (programme_id),
  foreign key (disease_investigation_id,organisation_id)
    references public.disease_investigations(id,organisation_id) on delete set null (disease_investigation_id),
  check ((entry_entity_type is null) = (entry_entity_id is null))
);
create index research_projects_org_status_updated_idx
  on public.research_projects(organisation_id,status,updated_at desc);
create index research_projects_org_programme_idx
  on public.research_projects(organisation_id,programme_id,created_at desc);
alter table public.research_projects enable row level security;
create policy research_projects_member_read on public.research_projects
  for select to authenticated using (private.is_org_member(organisation_id));
create policy research_projects_researcher_insert on public.research_projects
  for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy research_projects_researcher_update on public.research_projects
  for update to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy research_projects_admin_delete on public.research_projects
  for delete to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
grant select,insert,update,delete on public.research_projects to authenticated;
create trigger research_projects_set_updated_at before update on public.research_projects
  for each row execute function public.set_updated_at();

create table public.scientific_workflow_instances (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  project_id uuid not null,
  template_id uuid not null references public.scientific_workflow_templates(id) on delete restrict,
  template_key text not null,
  template_version integer not null,
  definition_snapshot jsonb not null check (jsonb_typeof(definition_snapshot) = 'object'),
  status text not null default 'active' check (status in ('active','blocked','review_required','completed','failed','cancelled','archived')),
  started_by uuid references auth.users(id) on delete set null,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  unique (id,organisation_id),
  foreign key (project_id,organisation_id)
    references public.research_projects(id,organisation_id) on delete cascade,
  unique (project_id,template_key,template_version,id),
  check ((status = 'completed') = (completed_at is not null))
);
create index scientific_workflow_instances_org_project_idx
  on public.scientific_workflow_instances(organisation_id,project_id,started_at desc);
create index scientific_workflow_instances_org_status_idx
  on public.scientific_workflow_instances(organisation_id,status,started_at desc);
alter table public.scientific_workflow_instances enable row level security;
create policy scientific_workflow_instances_member_read on public.scientific_workflow_instances
  for select to authenticated using (private.is_org_member(organisation_id));
create policy scientific_workflow_instances_researcher_insert on public.scientific_workflow_instances
  for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy scientific_workflow_instances_researcher_update on public.scientific_workflow_instances
  for update to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy scientific_workflow_instances_admin_delete on public.scientific_workflow_instances
  for delete to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
grant select,insert,update,delete on public.scientific_workflow_instances to authenticated;

create table public.scientific_workflow_steps (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  workflow_instance_id uuid not null,
  step_key text not null,
  title text not null,
  discipline text not null,
  step_type text not null check (step_type in ('research','computation','experiment','review','decision','external_analysis')),
  definition_snapshot jsonb not null check (jsonb_typeof(definition_snapshot) = 'object'),
  status text not null default 'blocked' check (status in (
    'not_applicable','blocked','available','in_progress','queued','running',
    'review_required','completed','failed','waived'
  )),
  prerequisite_snapshot jsonb not null default '[]'::jsonb check (jsonb_typeof(prerequisite_snapshot) = 'array'),
  blocked_reasons jsonb not null default '[]'::jsonb check (jsonb_typeof(blocked_reasons) = 'array'),
  input_refs jsonb not null default '[]'::jsonb check (jsonb_typeof(input_refs) = 'array'),
  output_refs jsonb not null default '[]'::jsonb check (jsonb_typeof(output_refs) = 'array'),
  engine_job_id uuid,
  waiver_rationale text,
  completed_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  started_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (id,organisation_id),
  unique (workflow_instance_id,step_key),
  foreign key (workflow_instance_id,organisation_id)
    references public.scientific_workflow_instances(id,organisation_id) on delete cascade,
  foreign key (engine_job_id,organisation_id)
    references public.scientific_engine_jobs(id,organisation_id) on delete set null (engine_job_id),
  check (status <> 'waived' or nullif(trim(waiver_rationale),'') is not null),
  check (status <> 'completed' or completed_at is not null)
);
create index scientific_workflow_steps_instance_status_idx
  on public.scientific_workflow_steps(organisation_id,workflow_instance_id,status);
create index scientific_workflow_steps_engine_job_idx
  on public.scientific_workflow_steps(engine_job_id,organisation_id)
  where engine_job_id is not null;
alter table public.scientific_workflow_steps enable row level security;
create policy scientific_workflow_steps_member_read on public.scientific_workflow_steps
  for select to authenticated using (private.is_org_member(organisation_id));
create policy scientific_workflow_steps_researcher_insert on public.scientific_workflow_steps
  for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy scientific_workflow_steps_researcher_update on public.scientific_workflow_steps
  for update to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy scientific_workflow_steps_admin_delete on public.scientific_workflow_steps
  for delete to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
grant select,insert,update,delete on public.scientific_workflow_steps to authenticated;
create trigger scientific_workflow_steps_set_updated_at before update on public.scientific_workflow_steps
  for each row execute function public.set_updated_at();

create table public.scientific_workflow_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  workflow_instance_id uuid not null,
  workflow_step_id uuid,
  event_type text not null check (event_type in (
    'workflow_started','step_unblocked','step_started','step_queued','step_running',
    'step_completed','step_failed','step_waived','step_marked_not_applicable',
    'inputs_attached','outputs_attached','review_requested','review_completed',
    'workflow_blocked','workflow_completed','workflow_cancelled'
  )),
  from_status text,
  to_status text,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  actor_id uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default now(),
  foreign key (workflow_instance_id,organisation_id)
    references public.scientific_workflow_instances(id,organisation_id) on delete cascade,
  foreign key (workflow_step_id,organisation_id)
    references public.scientific_workflow_steps(id,organisation_id) on delete cascade,
  check (workflow_step_id is not null or event_type in (
    'workflow_started','workflow_blocked','workflow_completed','workflow_cancelled'
  ))
);
create index scientific_workflow_events_instance_time_idx
  on public.scientific_workflow_events(organisation_id,workflow_instance_id,occurred_at desc);
alter table public.scientific_workflow_events enable row level security;
create policy scientific_workflow_events_member_read on public.scientific_workflow_events
  for select to authenticated using (private.is_org_member(organisation_id));
create policy scientific_workflow_events_researcher_insert on public.scientific_workflow_events
  for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher','reviewer']));
grant select,insert on public.scientific_workflow_events to authenticated;

create or replace function public.prevent_scientific_workflow_event_mutation()
returns trigger language plpgsql set search_path = public
as $$
begin
  raise exception 'Scientific workflow events are append-only';
end;
$$;
create trigger scientific_workflow_events_immutable
  before update or delete on public.scientific_workflow_events
  for each row execute function public.prevent_scientific_workflow_event_mutation();

comment on table public.scientific_workflow_templates is
  'Versioned, global scientific workflow definitions. Published definitions are copied into instances and must not be edited in place.';
comment on table public.research_projects is
  'Organisation-scoped research projects that may begin from a disease, target, antigen, compound, biomarker, structure, assay or dataset.';
comment on table public.scientific_workflow_instances is
  'Persisted project workflow runs pinned to an immutable template definition snapshot.';
comment on table public.scientific_workflow_steps is
  'Typed workflow steps with explicit prerequisite, input/output references and execution/review states. A step is not complete merely because a job was queued.';
comment on table public.scientific_workflow_events is
  'Append-only event history for scientific workflow state transitions.';
