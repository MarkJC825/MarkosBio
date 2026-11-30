-- Phase 2: connect target records to disease investigations and persist biological inputs.
alter table public.targets add column if not exists disease_investigation_id uuid;
alter table public.targets add constraint targets_disease_investigation_same_org_fk
  foreign key (disease_investigation_id, organisation_id)
  references public.disease_investigations(id, organisation_id)
  on delete set null (disease_investigation_id);
create index if not exists targets_disease_investigation_idx
  on public.targets (organisation_id, disease_investigation_id);

create table public.biological_records (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  disease_investigation_id uuid,
  target_id uuid,
  record_type text not null check (record_type in ('nucleotide_sequence','protein_sequence','protein_structure')),
  label text not null check (length(trim(label)) between 2 and 240),
  organism text,
  gene_symbol text,
  accession text,
  source_name text,
  source_version text,
  source_url text,
  retrieved_at timestamptz,
  content_text text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  validation_method text not null,
  validation_summary jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (disease_investigation_id, organisation_id)
    references public.disease_investigations(id, organisation_id)
    on delete set null (disease_investigation_id),
  foreign key (target_id, organisation_id)
    references public.targets(id, organisation_id)
    on delete set null (target_id),
  constraint biological_records_content_size_check check (
    (record_type = 'nucleotide_sequence' and length(content_text) between 1 and 2000000)
    or (record_type = 'protein_sequence' and length(content_text) between 1 and 200000)
    or (record_type = 'protein_structure' and length(content_text) between 1 and 8000000)
  )
);
create index biological_records_org_type_created_idx on public.biological_records (organisation_id, record_type, created_at desc);
create index biological_records_target_idx on public.biological_records (organisation_id, target_id);
create index biological_records_investigation_idx on public.biological_records (organisation_id, disease_investigation_id);
alter table public.biological_records enable row level security;
create policy biological_records_member_read on public.biological_records for select to authenticated using (private.is_org_member(organisation_id));
create policy biological_records_member_insert on public.biological_records for insert to authenticated with check (private.has_org_role(organisation_id, array['owner','admin','principal_investigator','researcher']));
create policy biological_records_member_update on public.biological_records for update to authenticated using (private.has_org_role(organisation_id, array['owner','admin','principal_investigator','researcher'])) with check (private.has_org_role(organisation_id, array['owner','admin','principal_investigator','researcher']));
create policy biological_records_member_delete on public.biological_records for delete to authenticated using (private.has_org_role(organisation_id, array['owner','admin','principal_investigator']));
create trigger biological_records_set_updated_at before update on public.biological_records for each row execute function public.set_updated_at();
grant select, insert, update, delete on public.biological_records to authenticated;

-- Curated pathogen variant observations. These are source-backed records,
-- not inferred variants or a live genomic surveillance feed.
create table public.pathogen_variants (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  disease_investigation_id uuid not null,
  organism text not null,
  gene_symbol text,
  reference_accession text not null,
  genome_assembly text,
  variant_identifier text not null,
  coordinate_system text not null default 'genomic_1_based',
  position bigint not null check (position > 0),
  reference_allele text not null,
  alternate_allele text not null,
  consequence text,
  evidence_class text not null default 'unassessed' check (evidence_class in ('unassessed','reported','literature_supported','computational_hypothesis','experimentally_observed','independently_replicated')),
  source_reference text not null,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (disease_investigation_id, organisation_id)
    references public.disease_investigations(id, organisation_id) on delete cascade
);
create index pathogen_variants_org_investigation_idx
  on public.pathogen_variants (organisation_id, disease_investigation_id, created_at desc);
alter table public.pathogen_variants enable row level security;
create policy pathogen_variants_member_read on public.pathogen_variants
  for select to authenticated using (private.is_org_member(organisation_id));
create policy pathogen_variants_member_insert on public.pathogen_variants
  for insert to authenticated with check (private.has_org_role(organisation_id, array['owner','admin','principal_investigator','researcher']));
create policy pathogen_variants_member_update on public.pathogen_variants
  for update to authenticated using (private.has_org_role(organisation_id, array['owner','admin','principal_investigator','researcher']))
  with check (private.has_org_role(organisation_id, array['owner','admin','principal_investigator','researcher']));
create policy pathogen_variants_member_delete on public.pathogen_variants
  for delete to authenticated using (private.has_org_role(organisation_id, array['owner','admin','principal_investigator']));
grant select, insert, update, delete on public.pathogen_variants to authenticated;
