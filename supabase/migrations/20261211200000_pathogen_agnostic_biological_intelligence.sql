-- Pathogen-agnostic biological intelligence: taxonomy, source records, validation, jobs and capabilities.
-- Additive and tenant-scoped. Existing scientific entities remain authoritative.
create table if not exists public.organism_taxa (
  id uuid primary key default gen_random_uuid(),
  ncbi_taxonomy_id bigint not null unique check (ncbi_taxonomy_id > 0),
  scientific_name text not null,
  rank text not null default 'no rank',
  parent_taxonomy_id bigint,
  organism_group text not null check (organism_group in ('virus','bacterium','archaeon','fungus','protozoan','helminth','other','unresolved')),
  lineage jsonb not null default '[]'::jsonb,
  synonyms jsonb not null default '[]'::jsonb,
  source_name text not null default 'NCBI Taxonomy',
  source_url text not null,
  source_version text,
  retrieved_at timestamptz not null default now(),
  last_checked_at timestamptz not null default now(),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  taxon_status text not null default 'resolved' check (taxon_status in ('resolved','merged','deleted','unavailable')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists organism_taxa_name_idx on public.organism_taxa using gin (to_tsvector('simple', scientific_name));

alter table public.organism_taxa enable row level security;
create policy organism_taxa_read on public.organism_taxa for select to authenticated using (true);
create policy organism_taxa_insert on public.organism_taxa for insert to authenticated with check (true);
create policy organism_taxa_update on public.organism_taxa for update to authenticated using (true) with check (true);
grant select,insert,update on public.organism_taxa to authenticated;

create table if not exists public.organism_contexts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  taxon_id uuid not null references public.organism_taxa(id) on delete restrict,
  submitted_name text not null,
  strain text,
  isolate text,
  lineage text,
  serotype text,
  genotype text,
  host_context text,
  specimen_context text,
  context_metadata jsonb not null default '{}'::jsonb,
  resolution_status text not null default 'resolved' check (resolution_status in ('resolved','ambiguous','unresolved','needs_strain_confirmation')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id, organisation_id)
);
create unique index if not exists organism_contexts_identity_uidx on public.organism_contexts(organisation_id,taxon_id,coalesce(strain,''),coalesce(isolate,''));
create index if not exists organism_contexts_org_taxon_idx on public.organism_contexts(organisation_id,taxon_id);
alter table public.organism_contexts enable row level security;
create policy organism_contexts_member_read on public.organism_contexts for select to authenticated using (private.is_org_member(organisation_id));
create policy organism_contexts_member_insert on public.organism_contexts for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy organism_contexts_member_update on public.organism_contexts for update to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher'])) with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy organism_contexts_member_delete on public.organism_contexts for delete to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
grant select,insert,update,delete on public.organism_contexts to authenticated;

create table if not exists public.external_source_records (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  organism_context_id uuid,
  taxon_id uuid references public.organism_taxa(id) on delete set null,
  record_type text not null check (record_type in ('taxonomy','nucleotide','protein','structure','chemical','bioactivity','literature')),
  source_name text not null,
  source_record_id text not null,
  accession_version text,
  source_url text not null,
  source_release text,
  organism_annotation text,
  source_taxonomy_id bigint,
  retrieved_at timestamptz not null default now(),
  checked_at timestamptz not null default now(),
  query_parameters jsonb not null default '{}'::jsonb,
  normalized_record jsonb not null default '{}'::jsonb,
  raw_sha256 text not null check (raw_sha256 ~ '^[0-9a-f]{64}$'),
  normalized_sha256 text not null check (normalized_sha256 ~ '^[0-9a-f]{64}$'),
  validation_status text not null default 'retrieved' check (validation_status in ('retrieved','identity_checked','identity_verified','conflicted','unresolved','not_assessed')),
  freshness_status text not null default 'current' check (freshness_status in ('current','stale','superseded','withdrawn','unknown')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(id,organisation_id),
  unique(organisation_id,source_name,source_record_id)
);
create index if not exists external_source_records_org_taxon_idx on public.external_source_records(organisation_id,taxon_id,record_type);
create index if not exists external_source_records_org_type_time_idx on public.external_source_records(organisation_id,record_type,retrieved_at desc);
alter table public.external_source_records enable row level security;
create policy external_source_records_member_read on public.external_source_records for select to authenticated using (private.is_org_member(organisation_id));
create policy external_source_records_member_insert on public.external_source_records for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy external_source_records_member_update on public.external_source_records for update to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher'])) with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy external_source_records_member_delete on public.external_source_records for delete to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
grant select,insert,update,delete on public.external_source_records to authenticated;

create table if not exists public.biological_validation_reports (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  external_source_record_id uuid not null,
  validator_id text not null,
  validator_version text not null,
  check_id text not null,
  status text not null check (status in ('passed','failed','warning','not_assessed','conflicted')),
  method text not null,
  inputs jsonb not null default '{}'::jsonb,
  result jsonb not null default '{}'::jsonb,
  limitations text[] not null default '{}',
  source_references jsonb not null default '[]'::jsonb,
  executed_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  foreign key(external_source_record_id,organisation_id) references public.external_source_records(id,organisation_id) on delete cascade
);
create index if not exists biological_validation_reports_record_idx on public.biological_validation_reports(organisation_id,external_source_record_id,executed_at desc);
alter table public.biological_validation_reports enable row level security;
create policy biological_validation_reports_member_read on public.biological_validation_reports for select to authenticated using (private.is_org_member(organisation_id));
create policy biological_validation_reports_member_insert on public.biological_validation_reports for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy biological_validation_reports_member_delete on public.biological_validation_reports for delete to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
grant select,insert,delete on public.biological_validation_reports to authenticated;

create table if not exists public.organism_retrieval_jobs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  organism_context_id uuid,
  idempotency_key text not null,
  requested_domains text[] not null,
  source_status jsonb not null default '{}'::jsonb,
  job_status text not null default 'queued' check (job_status in ('queued','running','partial','completed','failed','cancelled')),
  error_summary text,
  started_at timestamptz,
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(organisation_id,idempotency_key),
  foreign key(organism_context_id,organisation_id) references public.organism_contexts(id,organisation_id) on delete set null (organism_context_id)
);
create index if not exists organism_retrieval_jobs_status_idx on public.organism_retrieval_jobs(organisation_id,job_status,created_at desc);
alter table public.organism_retrieval_jobs enable row level security;
create policy organism_retrieval_jobs_member_read on public.organism_retrieval_jobs for select to authenticated using (private.is_org_member(organisation_id));
create policy organism_retrieval_jobs_member_insert on public.organism_retrieval_jobs for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy organism_retrieval_jobs_member_update on public.organism_retrieval_jobs for update to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher'])) with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
grant select,insert,update on public.organism_retrieval_jobs to authenticated;

create table if not exists public.organism_capability_profiles (
  id uuid primary key default gen_random_uuid(),
  profile_key text not null,
  version text not null,
  organism_group text not null check (organism_group in ('virus','bacterium','archaeon','fungus','protozoan','helminth','other')),
  supported_domains text[] not null default '{}',
  prerequisites jsonb not null default '{}'::jsonb,
  not_applicable_methods text[] not null default '{}',
  limitations text[] not null default '{}',
  profile_definition jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique(profile_key,version)
);
create index if not exists organism_capability_profiles_active_idx on public.organism_capability_profiles(organism_group,active);

insert into public.organism_capability_profiles(profile_key,version,organism_group,supported_domains,prerequisites,not_applicable_methods,limitations,profile_definition)
values
('viral-research','1.0.0','virus',array['taxonomy','nucleotide','protein','structure','chemical','bioactivity','literature'],'{"requires_reference_strain_context":true,"supports_segmented_genomes":true}'::jsonb,array['bacterial_essentiality_screen'],'{"strain and lineage specificity required","host dependence and genome segmentation must be represented"}'::jsonb,'{"workflow":"viral_genome_protein_target_assessment"}'::jsonb),
('bacterial-archaeal-research','1.0.0','bacterium',array['taxonomy','nucleotide','protein','structure','chemical','bioactivity','literature'],'{"assembly_and_strain_context":true,"plasmid_context":true}'::jsonb,array['viral_polyprotein_processing'],'{"species-level data must not silently substitute for strain-level data"}'::jsonb,'{"workflow":"prokaryotic_genome_target_assessment"}'::jsonb),
('archaeal-research','1.0.0','archaeon',array['taxonomy','nucleotide','protein','structure','chemical','bioactivity','literature'],'{"assembly_and_strain_context":true}'::jsonb,array['viral_polyprotein_processing'],'{"archaeal biology must not be inferred from bacterial assumptions"}'::jsonb,'{"workflow":"archaeal_genome_target_assessment"}'::jsonb),
('protozoan-helminth-research','1.0.0','protozoan',array['taxonomy','nucleotide','protein','structure','chemical','bioactivity','literature'],'{"life_stage_context_recommended":true,"host_context_recommended":true}'::jsonb,array['viral_polyprotein_processing'],'{"life-stage and host context can alter expression and essentiality"}'::jsonb,'{"workflow":"parasite_stage_aware_target_assessment"}'::jsonb),
('helminth-research','1.0.0','helminth',array['taxonomy','nucleotide','protein','structure','chemical','bioactivity','literature'],'{"life_stage_context_recommended":true,"host_context_recommended":true}'::jsonb,array['viral_polyprotein_processing'],'{"life-stage and host context can alter expression and essentiality"}'::jsonb,'{"workflow":"helminth_stage_aware_target_assessment"}'::jsonb),
('fungal-research','1.0.0','fungus',array['taxonomy','nucleotide','protein','structure','chemical','bioactivity','literature'],'{"strain_context_recommended":true,"ploidy_context_when_relevant":true}'::jsonb,array['viral_polyprotein_processing'],'{"ploidy and assembly context may affect interpretation"}'::jsonb,'{"workflow":"fungal_target_assessment"}'::jsonb),
('general-organism-research','1.0.0','other',array['taxonomy','nucleotide','protein','structure','chemical','bioactivity','literature'],'{"identity_review_required":true}'::jsonb,array[]::text[],'{"specialist workflows are not assumed available"}'::jsonb,'{"workflow":"evidence_first_general"}'::jsonb)
on conflict(profile_key,version) do nothing;
