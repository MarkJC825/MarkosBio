-- MARKOS BIO Discovery OS: initial multi-tenant research schema
-- Apply through Supabase migrations. Do not store secrets or raw patient identifiers here.
create extension if not exists pgcrypto;
create type public.membership_role as enum ('owner','admin','research_lead','scientist','reviewer','viewer');
create type public.programme_status as enum ('draft','active','paused','completed','archived');
create type public.evidence_kind as enum ('publication','database','protocol','internal_report','patent','other');
create type public.experiment_status as enum ('planned','running','completed','failed','cancelled');

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.organisation_memberships (
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.membership_role not null default 'viewer',
  created_at timestamptz not null default now(),
  primary key (organisation_id,user_id)
);
create table public.programmes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 180),
  slug text not null,
  disease_area text,
  therapeutic_hypothesis text,
  scientific_rationale text,
  status public.programme_status not null default 'draft',
  owner_user_id uuid references auth.users(id) on delete set null,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,slug),
  unique (id,organisation_id)
);
create table public.targets (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid not null,
  preferred_name text not null,
  organism text,
  gene_symbol text,
  uniprot_accession text,
  target_class text,
  biological_rationale text,
  validation_stage text not null default 'unassessed',
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (programme_id,organisation_id) references public.programmes(id,organisation_id) on delete cascade,
  unique (id,organisation_id)
);
create table public.compounds (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  preferred_name text,
  canonical_smiles text,
  isomeric_smiles text,
  inchi text,
  inchikey text,
  pubchem_cid text,
  chembl_id text,
  molecular_formula text,
  molecular_weight numeric(12,5),
  structure_source text,
  structure_standardisation text,
  registration_status text not null default 'unreviewed',
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null,
  unique (id,organisation_id)
);
create index compounds_inchikey_idx on public.compounds(organisation_id,inchikey) where inchikey is not null;
create table public.evidence_sources (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  kind public.evidence_kind not null,
  title text not null,
  authors text,
  publication_year integer check (publication_year between 1500 and 2200),
  doi text,
  external_url text,
  accession text,
  source_notes text,
  added_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null
);
create table public.experiment_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid not null,
  target_id uuid,
  compound_id uuid,
  title text not null,
  method_name text not null,
  protocol_version text,
  status public.experiment_status not null default 'planned',
  planned_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  operator_user_id uuid references auth.users(id) on delete set null,
  raw_result_location text,
  result_summary text,
  limitations text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (programme_id,organisation_id) references public.programmes(id,organisation_id) on delete cascade,
  foreign key (target_id,organisation_id) references public.targets(id,organisation_id) on delete set null,
  foreign key (compound_id,organisation_id) references public.compounds(id,organisation_id) on delete set null
);
create table public.audit_events (
  id bigint generated always as identity primary key,
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index programmes_org_status_idx on public.programmes(organisation_id,status);
create index targets_programme_idx on public.targets(organisation_id,programme_id);
create index evidence_programme_idx on public.evidence_sources(organisation_id,programme_id);
create index experiments_programme_idx on public.experiment_runs(organisation_id,programme_id,status);
create index audit_org_created_idx on public.audit_events(organisation_id,created_at desc);

create or replace function public.is_org_member(target_org uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.organisation_memberships m where m.organisation_id=target_org and m.user_id=auth.uid()) $$;
create or replace function public.has_org_role(target_org uuid, allowed public.membership_role[])
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.organisation_memberships m where m.organisation_id=target_org and m.user_id=auth.uid() and m.role=any(allowed)) $$;

alter table public.organisations enable row level security;
alter table public.profiles enable row level security;
alter table public.organisation_memberships enable row level security;
alter table public.programmes enable row level security;
alter table public.targets enable row level security;
alter table public.compounds enable row level security;
alter table public.evidence_sources enable row level security;
alter table public.experiment_runs enable row level security;
alter table public.audit_events enable row level security;

create policy "members read organisations" on public.organisations for select to authenticated using (public.is_org_member(id));
create policy "users read own profile" on public.profiles for select to authenticated using (user_id=auth.uid());
create policy "users update own profile" on public.profiles for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy "members read memberships" on public.organisation_memberships for select to authenticated using (public.is_org_member(organisation_id));
create policy "admins manage memberships" on public.organisation_memberships for all to authenticated using (public.has_org_role(organisation_id,array['owner','admin']::public.membership_role[])) with check (public.has_org_role(organisation_id,array['owner','admin']::public.membership_role[]));
create policy "members read programmes" on public.programmes for select to authenticated using (public.is_org_member(organisation_id));
create policy "research roles manage programmes" on public.programmes for all to authenticated using (public.has_org_role(organisation_id,array['owner','admin','research_lead','scientist']::public.membership_role[])) with check (public.has_org_role(organisation_id,array['owner','admin','research_lead','scientist']::public.membership_role[]));
create policy "members read targets" on public.targets for select to authenticated using (public.is_org_member(organisation_id));
create policy "research roles manage targets" on public.targets for all to authenticated using (public.has_org_role(organisation_id,array['owner','admin','research_lead','scientist']::public.membership_role[])) with check (public.has_org_role(organisation_id,array['owner','admin','research_lead','scientist']::public.membership_role[]));
create policy "members read compounds" on public.compounds for select to authenticated using (public.is_org_member(organisation_id));
create policy "research roles manage compounds" on public.compounds for all to authenticated using (public.has_org_role(organisation_id,array['owner','admin','research_lead','scientist']::public.membership_role[])) with check (public.has_org_role(organisation_id,array['owner','admin','research_lead','scientist']::public.membership_role[]));
create policy "members read evidence" on public.evidence_sources for select to authenticated using (public.is_org_member(organisation_id));
create policy "research roles manage evidence" on public.evidence_sources for all to authenticated using (public.has_org_role(organisation_id,array['owner','admin','research_lead','scientist']::public.membership_role[])) with check (public.has_org_role(organisation_id,array['owner','admin','research_lead','scientist']::public.membership_role[]));
create policy "members read experiments" on public.experiment_runs for select to authenticated using (public.is_org_member(organisation_id));
create policy "research roles manage experiments" on public.experiment_runs for all to authenticated using (public.has_org_role(organisation_id,array['owner','admin','research_lead','scientist']::public.membership_role[])) with check (public.has_org_role(organisation_id,array['owner','admin','research_lead','scientist']::public.membership_role[]));
create policy "admins read audit events" on public.audit_events for select to authenticated using (public.has_org_role(organisation_id,array['owner','admin']::public.membership_role[]));
create policy "authenticated members append audit events" on public.audit_events for insert to authenticated with check (public.is_org_member(organisation_id) and actor_user_id=auth.uid());

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at=now(); return new; end $$;
create trigger organisations_updated_at before update on public.organisations for each row execute function public.set_updated_at();
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger programmes_updated_at before update on public.programmes for each row execute function public.set_updated_at();
create trigger targets_updated_at before update on public.targets for each row execute function public.set_updated_at();
create trigger compounds_updated_at before update on public.compounds for each row execute function public.set_updated_at();
create trigger experiments_updated_at before update on public.experiment_runs for each row execute function public.set_updated_at();

-- Deliberately no public policies. Organisation provisioning/invitations are performed
-- through a trusted server-side workflow after auth and membership checks.
