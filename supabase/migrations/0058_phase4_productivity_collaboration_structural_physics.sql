-- Phase 4 P3: reusable protocols, structural interaction/MD records,
-- cross-lab collaboration, operational notifications and publication bundles.
-- Durable schema foundation. MD execution still requires a validated OpenMM worker.

create table if not exists public.protocol_templates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  name text not null,
  description text,
  template_type text not null check (template_type in ('wet_lab_sop','docking_protocol','qc_rule_set')),
  version integer not null default 1 check (version > 0),
  is_shared boolean not null default false,
  protocol_definition jsonb not null default '{}'::jsonb,
  plate_roles jsonb not null default '{}'::jsonb,
  measurement_units jsonb not null default '{}'::jsonb,
  qc_thresholds jsonb not null default '{}'::jsonb,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  unique (organisation_id, name, template_type, version)
);
create index if not exists protocol_templates_org_type_idx
  on public.protocol_templates(organisation_id,template_type,updated_at desc);

create table if not exists public.programme_collaborator_invitations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid not null,
  invited_email text not null,
  invited_user_id uuid references auth.users(id) on delete set null,
  invited_role text not null check (invited_role in ('external_reviewer','research_scientist')),
  permission_scope text not null default 'read_review' check (permission_scope in ('read_only','read_review')),
  institution_name text,
  invitation_token_hash text not null unique,
  status text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
  invited_by uuid not null references auth.users(id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, organisation_id)
);
create index if not exists programme_collab_invites_programme_idx
  on public.programme_collaborator_invitations(organisation_id,programme_id,status);

create table if not exists public.programme_collaborators (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  collaborator_role text not null check (collaborator_role in ('external_reviewer','research_scientist')),
  permission_scope text not null check (permission_scope in ('read_only','read_review')),
  institution_name text,
  invited_by uuid not null references auth.users(id),
  invitation_id uuid references public.programme_collaborator_invitations(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organisation_id,programme_id,user_id)
);
create index if not exists programme_collaborators_user_idx
  on public.programme_collaborators(user_id,organisation_id,programme_id);

create table if not exists public.operational_notifications (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in (
    'compute_job_completed','compute_job_failed','stage_gate_review_requested',
    'artefact_verification_pending','collaborator_invited','review_decision'
  )),
  title text not null,
  message text not null,
  resource_type text,
  resource_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists operational_notifications_inbox_idx
  on public.operational_notifications(recipient_user_id,read_at,created_at desc);

create table if not exists public.screening_interaction_summaries (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  screening_job_id uuid,
  compound_id uuid,
  target_id uuid,
  pose_artifact_id uuid,
  analysis_engine text not null default 'rdkit',
  engine_version text,
  ligand_atom_map jsonb not null default '[]'::jsonb,
  interactions jsonb not null default '[]'::jsonb,
  minimum_contact_distance_angstrom numeric,
  cutoff_angstrom numeric not null default 4.0 check (cutoff_angstrom > 0),
  source_pose_checksum_sha256 text,
  analysis_status text not null default 'pending' check (analysis_status in ('pending','completed','failed','review_required')),
  limitations text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists screening_interactions_job_idx
  on public.screening_interaction_summaries(organisation_id,screening_job_id,created_at desc);

create table if not exists public.molecular_dynamics_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  screening_job_id uuid,
  interaction_summary_id uuid references public.screening_interaction_summaries(id) on delete set null,
  pose_artifact_id uuid,
  engine text not null default 'openmm',
  engine_version text,
  force_field text not null default 'amber14-all.xml',
  water_model text not null default 'amber14/tip3p.xml',
  simulation_parameters jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued','claimed','preparing','running','completed','failed','cancelled')),
  worker_job_id uuid references public.scientific_engine_jobs(id) on delete set null,
  trajectory_artifact_id uuid,
  metrics jsonb not null default '{}'::jsonb,
  backbone_rmsd_angstrom numeric,
  pose_checksum_sha256 text,
  error_message text,
  submitted_by uuid references auth.users(id),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists molecular_dynamics_queue_idx
  on public.molecular_dynamics_runs(status,created_at) where status in ('queued','claimed','preparing','running');
create index if not exists molecular_dynamics_org_job_idx
  on public.molecular_dynamics_runs(organisation_id,screening_job_id,created_at desc);

create table if not exists public.publication_data_bundles (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  candidate_id uuid,
  compound_id uuid,
  status text not null default 'queued' check (status in ('queued','building','completed','failed','expired')),
  storage_bucket text not null default 'research-artifacts',
  storage_path text,
  manifest jsonb not null default '{}'::jsonb,
  checksum_manifest jsonb not null default '{}'::jsonb,
  bundle_checksum_sha256 text,
  source_snapshot jsonb not null default '{}'::jsonb,
  error_message text,
  requested_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  expires_at timestamptz
);
create index if not exists publication_bundles_org_candidate_idx
  on public.publication_data_bundles(organisation_id,candidate_id,created_at desc);

-- All new records are tenant-scoped. Collaborators are granted programme-specific
-- access by application actions; these base policies retain organisation membership
-- as the minimum access boundary. Programme collaborator policies are additive.
alter table public.protocol_templates enable row level security;
alter table public.programme_collaborator_invitations enable row level security;
alter table public.programme_collaborators enable row level security;
alter table public.operational_notifications enable row level security;
alter table public.screening_interaction_summaries enable row level security;
alter table public.molecular_dynamics_runs enable row level security;
alter table public.publication_data_bundles enable row level security;

do $$
declare t text;
begin
 foreach t in array array[
  'protocol_templates','programme_collaborator_invitations','programme_collaborators',
  'operational_notifications','screening_interaction_summaries','molecular_dynamics_runs',
  'publication_data_bundles'
 ] loop
  execute format('drop policy if exists %I on public.%I', t||'_member_access', t);
  execute format(
   'create policy %I on public.%I for all to authenticated using (private.is_org_member(organisation_id)) with check (private.is_org_member(organisation_id))',
   t||'_member_access',t
  );
 end loop;
end $$;

grant select,insert,update,delete on
 public.protocol_templates, public.programme_collaborator_invitations,
 public.programme_collaborators, public.operational_notifications,
 public.screening_interaction_summaries, public.molecular_dynamics_runs,
 public.publication_data_bundles to authenticated;

comment on table public.molecular_dynamics_runs is
 'Queue and provenance record for OpenMM stability simulations. A queued record is not evidence that a simulation executed.';
comment on table public.screening_interaction_summaries is
 'Residue-level interaction summaries derived from a specific docked pose; computed contacts are not experimental binding evidence.';
comment on table public.publication_data_bundles is
 'Publication export job metadata and immutable source snapshot; bundle contents require a trusted worker.';
