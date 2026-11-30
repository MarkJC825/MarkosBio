-- MARKOS BIO Discovery OS: tenant-safe research domain foundation.
create extension if not exists pgcrypto;

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  slug text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.organisation_memberships (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'researcher' check (role in ('owner','admin','researcher','contributor','viewer')),
  created_at timestamptz not null default now(),
  unique (organisation_id,user_id),
  unique (id,organisation_id)
);
create index memberships_user_idx on public.organisation_memberships(user_id);

create table public.programmes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 160),
  disease_area text not null check (char_length(trim(disease_area)) between 2 and 160),
  research_question text,
  rationale text,
  stage text not null default 'discovery' check (stage in ('discovery','target_validation','hit_identification','hit_to_lead','lead_optimisation','preclinical_research','paused','closed')),
  status text not null default 'active' check (status in ('active','paused','completed','archived')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,organisation_id)
);
create index programmes_org_updated_idx on public.programmes(organisation_id,updated_at desc);

create table public.targets (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  name text not null check (char_length(trim(name)) between 2 and 180),
  gene_symbol text,
  organism text,
  target_type text,
  accession text,
  biological_rationale text,
  validation_status text not null default 'unassessed' check (validation_status in ('unassessed','hypothesis','literature_supported','experimentally_observed','independently_replicated','validated')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,organisation_id),
  constraint targets_programme_id_organisation_id_fkey foreign key (programme_id,organisation_id) references public.programmes(id,organisation_id) on delete restrict
);
create index targets_org_programme_idx on public.targets(organisation_id,programme_id);

create table public.compounds (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  preferred_name text not null check (char_length(trim(preferred_name)) between 1 and 180),
  submitted_smiles text,
  standardised_smiles text,
  inchi_key text,
  pubchem_cid text,
  chembl_id text,
  molecular_formula text,
  molecular_weight numeric(12,5),
  source_type text not null default 'manual' check (source_type in ('manual','public_database','natural_product','partner_supplied','synthetic')),
  source_reference text,
  evidence_level text not null default 'computational_hypothesis' check (evidence_level in ('computational_hypothesis','literature_supported_hypothesis','experimentally_observed','independently_replicated','validated_lead','preclinical_candidate')),
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,organisation_id),
  constraint compounds_programme_id_organisation_id_fkey foreign key (programme_id,organisation_id) references public.programmes(id,organisation_id) on delete restrict
);
create index compounds_org_programme_idx on public.compounds(organisation_id,programme_id);
create index compounds_inchi_key_idx on public.compounds(inchi_key) where inchi_key is not null;

create table public.evidence_sources (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  title text not null check (char_length(trim(title)) between 2 and 500),
  source_type text not null check (source_type in ('publication','database','patent','protocol','internal_report','other')),
  doi text,
  accession text,
  url text,
  publication_year integer check (publication_year is null or publication_year between 1500 and 2200),
  notes text,
  retrieved_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (id,organisation_id),
  constraint evidence_sources_programme_id_organisation_id_fkey foreign key (programme_id,organisation_id) references public.programmes(id,organisation_id) on delete restrict
);
create index evidence_org_programme_idx on public.evidence_sources(organisation_id,programme_id);

create table public.experiment_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  target_id uuid,
  compound_id uuid,
  name text not null check (char_length(trim(name)) between 2 and 180),
  experiment_type text not null check (experiment_type in ('biochemical_assay','cell_based_assay','in_vivo_study','analytical','computational','other')),
  protocol_version text,
  biological_system text,
  controls text,
  replicate_count integer check (replicate_count is null or replicate_count > 0),
  status text not null default 'planned' check (status in ('planned','in_progress','completed','failed','review_required')),
  outcome_summary text,
  limitations text,
  performed_at date,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint experiment_runs_programme_id_organisation_id_fkey foreign key (programme_id,organisation_id) references public.programmes(id,organisation_id) on delete restrict,
  constraint experiment_runs_target_id_organisation_id_fkey foreign key (target_id,organisation_id) references public.targets(id,organisation_id) on delete restrict,
  constraint experiment_runs_compound_id_organisation_id_fkey foreign key (compound_id,organisation_id) references public.compounds(id,organisation_id) on delete restrict
);
create index experiments_org_programme_idx on public.experiment_runs(organisation_id,programme_id);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_org_created_idx on public.audit_events(organisation_id,created_at desc);

create or replace function public.has_org_access(target_org uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists (select 1 from public.organisation_memberships m where m.organisation_id=target_org and m.user_id=auth.uid()) $$;

create or replace function public.has_org_write_access(target_org uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists (select 1 from public.organisation_memberships m where m.organisation_id=target_org and m.user_id=auth.uid() and m.role in ('owner','admin','researcher','contributor')) $$;

alter table public.organisations enable row level security;
alter table public.organisation_memberships enable row level security;
alter table public.programmes enable row level security;
alter table public.targets enable row level security;
alter table public.compounds enable row level security;
alter table public.evidence_sources enable row level security;
alter table public.experiment_runs enable row level security;
alter table public.audit_events enable row level security;

create policy "members read organisations" on public.organisations for select to authenticated using (public.has_org_access(id));
create policy "members read memberships" on public.organisation_memberships for select to authenticated using (public.has_org_access(organisation_id));
create policy "members read programmes" on public.programmes for select to authenticated using (public.has_org_access(organisation_id));
create policy "writers create programmes" on public.programmes for insert to authenticated with check (public.has_org_write_access(organisation_id) and created_by=auth.uid());
create policy "writers update programmes" on public.programmes for update to authenticated using (public.has_org_write_access(organisation_id)) with check (public.has_org_write_access(organisation_id));
create policy "admins delete programmes" on public.programmes for delete to authenticated using (exists(select 1 from public.organisation_memberships m where m.organisation_id=programmes.organisation_id and m.user_id=auth.uid() and m.role in ('owner','admin')));
create policy "members read targets" on public.targets for select to authenticated using (public.has_org_access(organisation_id));
create policy "writers manage targets" on public.targets for all to authenticated using (public.has_org_write_access(organisation_id)) with check (public.has_org_write_access(organisation_id) and created_by=auth.uid());
create policy "members read compounds" on public.compounds for select to authenticated using (public.has_org_access(organisation_id));
create policy "writers manage compounds" on public.compounds for all to authenticated using (public.has_org_write_access(organisation_id)) with check (public.has_org_write_access(organisation_id) and created_by=auth.uid());
create policy "members read evidence" on public.evidence_sources for select to authenticated using (public.has_org_access(organisation_id));
create policy "writers manage evidence" on public.evidence_sources for all to authenticated using (public.has_org_write_access(organisation_id)) with check (public.has_org_write_access(organisation_id) and created_by=auth.uid());
create policy "members read experiments" on public.experiment_runs for select to authenticated using (public.has_org_access(organisation_id));
create policy "writers manage experiments" on public.experiment_runs for all to authenticated using (public.has_org_write_access(organisation_id) and created_by=auth.uid()) with check (public.has_org_write_access(organisation_id) and created_by=auth.uid());
create policy "members read audit events" on public.audit_events for select to authenticated using (public.has_org_access(organisation_id));
create policy "writers append audit events" on public.audit_events for insert to authenticated with check (public.has_org_write_access(organisation_id) and actor_user_id=auth.uid());

grant usage on schema public to authenticated;
grant select on public.organisations,public.organisation_memberships,public.programmes,public.targets,public.compounds,public.evidence_sources,public.experiment_runs,public.audit_events to authenticated;
grant insert,update,delete on public.programmes,public.targets,public.compounds,public.evidence_sources,public.experiment_runs to authenticated;
grant insert on public.audit_events to authenticated;
