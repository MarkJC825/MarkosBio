-- MARKOS BIO Discovery OS
-- Core relational model. Apply only when Supabase is connected and reviewed.
-- This migration is intentionally not executed by the browser-only development build.
create extension if not exists pgcrypto;

create table if not exists public.organisations (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(trim(name)) between 2 and 160),
 slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

create table if not exists public.organisation_memberships (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null default 'researcher' check (role in ('owner','admin','principal_investigator','researcher','reviewer','viewer')),
 created_at timestamptz not null default now(),
 unique (organisation_id,user_id)
);
create index if not exists organisation_memberships_user_idx on public.organisation_memberships(user_id);

create table if not exists public.programmes (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 name text not null check (length(trim(name)) between 2 and 180),
 disease_area text not null,
 research_question text,
 scientific_rationale text,
 discovery_stage text not null default 'discovery' check (discovery_stage in ('discovery','target_assessment','hit_identification','hit_to_lead','lead_optimisation','preclinical','paused','closed')),
 status text not null default 'active' check (status in ('active','paused','completed','archived')),
 owner_id uuid references auth.users(id) on delete set null,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists programmes_org_updated_idx on public.programmes(organisation_id,updated_at desc);

create table if not exists public.targets (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid references public.programmes(id) on delete set null,
 preferred_name text not null,
 gene_symbol text,
 organism text not null,
 taxon_id text,
 uniprot_accession text,
 ensembl_id text,
 target_class text,
 protein_sequence text,
 sequence_checksum text,
 structure_accession text,
 structure_source text,
 structure_version text,
 biological_rationale text,
 validation_status text not null default 'unassessed' check (validation_status in ('unassessed','literature_supported','computational_hypothesis','experimentally_observed','independently_replicated')),
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists targets_org_programme_idx on public.targets(organisation_id,programme_id);

create table if not exists public.compounds (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid references public.programmes(id) on delete set null,
 preferred_name text not null,
 internal_code text,
 submitted_smiles text,
 canonical_smiles text,
 isomeric_smiles text,
 inchi text,
 inchikey text,
 molecular_formula text,
 molecular_weight numeric(14,6),
 formal_charge integer,
 stereochemistry_status text,
 source_type text not null default 'manual' check (source_type in ('manual','literature','database','natural_product','synthetic','vendor','other')),
 source_reference text,
 source_organism text,
 source_collection text,
 evidence_class text not null default 'computational_hypothesis' check (evidence_class in ('computational_hypothesis','literature_supported_hypothesis','experimentally_observed','independently_replicated','validated_lead','preclinical_candidate')),
 structure_standardisation_version text,
 notes text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique (organisation_id,inchikey)
);
create index if not exists compounds_org_programme_idx on public.compounds(organisation_id,programme_id);
create index if not exists compounds_inchikey_idx on public.compounds(inchikey) where inchikey is not null;

create table if not exists public.evidence_sources (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 source_type text not null check (source_type in ('publication','database','protocol','report','patent','dataset','other')),
 title text not null,
 authors text,
 publication_year integer check (publication_year between 1500 and 2200),
 doi text,
 pmid text,
 accession text,
 url text,
 publisher text,
 version text,
 accessed_at timestamptz,
 abstract_or_summary text,
 limitations text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 unique (organisation_id,doi)
);
create index if not exists evidence_sources_org_year_idx on public.evidence_sources(organisation_id,publication_year desc);

create table if not exists public.target_evidence (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 target_id uuid not null references public.targets(id) on delete cascade,
 evidence_source_id uuid not null references public.evidence_sources(id) on delete cascade,
 evidence_type text not null,
 finding text not null,
 confidence text not null default 'uncertain' check (confidence in ('low','moderate','high','uncertain')),
 limitations text,
 created_at timestamptz not null default now(),
 unique(target_id,evidence_source_id,evidence_type)
);

create table if not exists public.compound_evidence (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 compound_id uuid not null references public.compounds(id) on delete cascade,
 evidence_source_id uuid not null references public.evidence_sources(id) on delete cascade,
 evidence_type text not null,
 finding text not null,
 confidence text not null default 'uncertain' check (confidence in ('low','moderate','high','uncertain')),
 limitations text,
 created_at timestamptz not null default now(),
 unique(compound_id,evidence_source_id,evidence_type)
);

create table if not exists public.screening_jobs (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid references public.programmes(id) on delete set null,
 target_id uuid references public.targets(id) on delete set null,
 name text not null,
 method text not null check (method in ('molecular_docking','pharmacophore_screening','similarity_search','molecular_dynamics','property_filtering','other')),
 software_name text,
 software_version text,
 parameters jsonb not null default '{}'::jsonb,
 input_dataset_name text,
 input_dataset_version text,
 input_dataset_checksum text,
 protocol_reference text,
 status text not null default 'planned' check (status in ('planned','queued','running','completed','failed','review_required','cancelled')),
 started_at timestamptz,
 completed_at timestamptz,
 failure_reason text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

create table if not exists public.screening_results (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 screening_job_id uuid not null references public.screening_jobs(id) on delete cascade,
 compound_id uuid not null references public.compounds(id) on delete cascade,
 score_name text not null,
 score_value numeric,
 score_unit text,
 rank integer,
 raw_output_reference text,
 interpretation text,
 limitations text,
 created_at timestamptz not null default now(),
 unique(screening_job_id,compound_id,score_name)
);

create table if not exists public.experiments (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid references public.programmes(id) on delete set null,
 target_id uuid references public.targets(id) on delete set null,
 compound_id uuid references public.compounds(id) on delete set null,
 name text not null,
 experiment_type text not null,
 protocol_name text,
 protocol_version text,
 protocol_reference text,
 biological_system text,
 controls jsonb not null default '{}'::jsonb,
 conditions jsonb not null default '{}'::jsonb,
 replicate_design jsonb not null default '{}'::jsonb,
 status text not null default 'planned' check (status in ('planned','in_progress','completed','failed','review_required')),
 performed_on date,
 performed_by uuid references auth.users(id) on delete set null,
 deviations text,
 limitations text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

create table if not exists public.assay_results (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 experiment_id uuid not null references public.experiments(id) on delete cascade,
 endpoint text not null,
 value_numeric numeric,
 value_text text,
 unit text,
 replicate_label text,
 analysis_method text,
 raw_data_reference text,
 quality_flag text not null default 'unreviewed' check (quality_flag in ('unreviewed','accepted','excluded','review_required')),
 exclusion_reason text,
 created_at timestamptz not null default now()
);

create table if not exists public.candidate_assessments (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid not null references public.programmes(id) on delete cascade,
 compound_id uuid not null references public.compounds(id) on delete cascade,
 assessment_stage text not null,
 decision text not null check (decision in ('advance','hold','reject','more_data_required')),
 rationale text not null,
 evidence_summary jsonb not null default '{}'::jsonb,
 known_liabilities jsonb not null default '[]'::jsonb,
 unresolved_questions jsonb not null default '[]'::jsonb,
 reviewed_by uuid references auth.users(id) on delete set null,
 reviewed_at timestamptz,
 created_at timestamptz not null default now()
);

create table if not exists public.research_files (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid references public.programmes(id) on delete set null,
 storage_path text not null,
 original_filename text not null,
 mime_type text,
 file_size_bytes bigint check(file_size_bytes is null or file_size_bytes >= 0),
 checksum_sha256 text,
 classification text not null default 'confidential' check(classification in ('public','internal','confidential','restricted')),
 uploaded_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 unique(organisation_id,storage_path)
);

create table if not exists public.audit_events (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 action text not null,
 entity_type text not null,
 entity_id uuid,
 change_summary jsonb not null default '{}'::jsonb,
 occurred_at timestamptz not null default now()
);
create index if not exists audit_events_org_time_idx on public.audit_events(organisation_id,occurred_at desc);

-- Membership helper avoids recursive membership RLS policies.
create or replace function public.is_org_member(target_org uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.organisation_memberships m where m.organisation_id=target_org and m.user_id=auth.uid()) $$;
create or replace function public.has_org_role(target_org uuid, allowed_roles text[])
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.organisation_memberships m where m.organisation_id=target_org and m.user_id=auth.uid() and m.role=any(allowed_roles)) $$;

alter table public.organisations enable row level security;
alter table public.organisation_memberships enable row level security;
alter table public.programmes enable row level security;
alter table public.targets enable row level security;
alter table public.compounds enable row level security;
alter table public.evidence_sources enable row level security;
alter table public.target_evidence enable row level security;
alter table public.compound_evidence enable row level security;
alter table public.screening_jobs enable row level security;
alter table public.screening_results enable row level security;
alter table public.experiments enable row level security;
alter table public.assay_results enable row level security;
alter table public.candidate_assessments enable row level security;
alter table public.research_files enable row level security;
alter table public.audit_events enable row level security;

create policy "members read their organisations" on public.organisations for select using(public.is_org_member(id));
create policy "members read membership list" on public.organisation_memberships for select using(public.is_org_member(organisation_id));
create policy "admins manage memberships" on public.organisation_memberships for all using(public.has_org_role(organisation_id,array['owner','admin'])) with check(public.has_org_role(organisation_id,array['owner','admin']));

-- All research rows are tenant-scoped. Mutations require a member; administrative
-- operations can be tightened by role in subsequent policy revisions.
do $policies$
declare t text;
begin
 foreach t in array array['programmes','targets','compounds','evidence_sources','target_evidence','compound_evidence','screening_jobs','screening_results','experiments','assay_results','candidate_assessments','research_files','audit_events'] loop
  execute format('create policy %I on public.%I for select using (public.is_org_member(organisation_id))',t||'_member_read',t);
  execute format('create policy %I on public.%I for insert with check (public.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'',''researcher'']))',t||'_member_insert',t);
  if t <> 'audit_events' then
   execute format('create policy %I on public.%I for update using (public.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'',''researcher''])) with check (public.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'',''researcher'']))',t||'_member_update',t);
   execute format('create policy %I on public.%I for delete using (public.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'']))',t||'_member_delete',t);
  end if;
 end loop;
end $policies$;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at=now(); return new; end $$;
do $triggers$
declare t text;
begin
 foreach t in array array['organisations','programmes','targets','compounds','screening_jobs','experiments'] loop
  execute format('drop trigger if exists %I on public.%I',t||'_set_updated_at',t);
  execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()',t||'_set_updated_at',t);
 end loop;
end $triggers$;
