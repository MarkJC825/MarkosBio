-- Phase 3 P2: candidate lifecycle, batch screening queue, and governed research artefacts.
-- Additive only: preserve existing candidate review fields and generated scientific outputs.

-- Composite uniqueness supports tenant-safe foreign keys while preserving the UUID primary keys.
create unique index if not exists compounds_id_organisation_uidx on public.compounds(id,organisation_id);
create unique index if not exists targets_id_organisation_uidx on public.targets(id,organisation_id);

alter table public.scientific_candidates
  drop constraint if exists scientific_candidates_candidate_type_check;
alter table public.scientific_candidates
  add constraint scientific_candidates_candidate_type_check
  check (candidate_type in (
    'mhc_i_peptide','mhc_ii_peptide','b_cell_epitope','protein_antigen',
    'small_molecule','natural_product','peptide','vaccine','biologic',
    'protein_target','diagnostic_biomarker','other'
  ));

alter table public.scientific_candidates
  add column if not exists status text not null default 'identified',
  add column if not exists target_id uuid,
  add column if not exists source_compound_id uuid,
  add column if not exists docking_affinity_kcal numeric,
  add column if not exists experimental_potency_value numeric,
  add column if not exists experimental_potency_endpoint text,
  add column if not exists experimental_potency_unit text,
  add column if not exists mammalian_cytotoxicity_value numeric,
  add column if not exists mammalian_cytotoxicity_unit text,
  add column if not exists molecular_weight numeric,
  add column if not exists clogp numeric,
  add column if not exists tpsa numeric,
  add column if not exists lipinski_status text,
  add column if not exists evidence_completeness jsonb not null default '{}'::jsonb,
  add column if not exists known_liabilities jsonb not null default '[]'::jsonb,
  add column if not exists candidate_metadata jsonb not null default '{}'::jsonb;

alter table public.scientific_candidates
  add constraint scientific_candidates_status_check
  check (status in ('identified','preliminary_hit','confirmed_hit','lead_candidate','under_optimisation','on_hold','rejected','advanced'));
alter table public.scientific_candidates
  add constraint scientific_candidates_potency_endpoint_check
  check (experimental_potency_endpoint is null or experimental_potency_endpoint in ('IC50','EC50'));
alter table public.scientific_candidates
  add constraint scientific_candidates_lipinski_status_check
  check (lipinski_status is null or lipinski_status in ('pass','fail','not_assessed'));
alter table public.scientific_candidates
  add constraint scientific_candidates_positive_assay_values_check
  check ((experimental_potency_value is null or experimental_potency_value > 0)
     and (mammalian_cytotoxicity_value is null or mammalian_cytotoxicity_value > 0));
alter table public.scientific_candidates
  add constraint scientific_candidates_target_same_org_fk
  foreign key (target_id, organisation_id)
  references public.targets(id, organisation_id) on delete set null (target_id);
alter table public.scientific_candidates
  add constraint scientific_candidates_compound_same_org_fk
  foreign key (source_compound_id, organisation_id)
  references public.compounds(id, organisation_id) on delete set null (source_compound_id);

create index if not exists scientific_candidates_org_status_idx
  on public.scientific_candidates(organisation_id,status,created_at desc);
create index if not exists scientific_candidates_org_target_idx
  on public.scientific_candidates(organisation_id,target_id,status);
create index if not exists scientific_candidates_org_compound_idx
  on public.scientific_candidates(organisation_id,source_compound_id);

-- Keep legacy artifact_type values stable; the broader research classification is additive.
alter table public.research_artifacts
  add column if not exists research_category text,
  add column if not exists verification_status text not null default 'unverified',
  add column if not exists is_external_upload boolean not null default false,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_notes text,
  add column if not exists duplicate_of_artifact_id uuid,
  add column if not exists original_filename text,
  add column if not exists uploaded_mime_type text;

-- Existing system-generated artefacts are retained as unverified, not misclassified as new external uploads.
update public.research_artifacts set verification_status='unverified', is_external_upload=false;

alter table public.research_artifacts
  add constraint research_artifacts_category_check
  check (research_category is null or research_category in (
    'literature','experimental_raw','computational_output','chemical_file',
    'structural_file','protocol_sop','report'
  ));
alter table public.research_artifacts
  add constraint research_artifacts_verification_status_check
  check (verification_status in ('quarantined','unverified','approved','rejected','duplicate'));
alter table public.research_artifacts
  add constraint research_artifacts_checksum_format_check
  check (checksum_sha256 is null or checksum_sha256 ~ '^[0-9a-f]{64}$');
alter table public.research_artifacts
  add constraint research_artifacts_duplicate_same_org_fk
  foreign key (duplicate_of_artifact_id,organisation_id)
  references public.research_artifacts(id,organisation_id) on delete set null (duplicate_of_artifact_id);

create index if not exists research_artifacts_org_verification_idx
  on public.research_artifacts(organisation_id,verification_status,created_at desc);
create index if not exists research_artifacts_org_checksum_idx
  on public.research_artifacts(organisation_id,checksum_sha256)
  where checksum_sha256 is not null;

-- Durable batch records preserve the exact uploaded library and each ligand's validation/run state.
create table if not exists public.screening_batches (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  programme_id uuid,
  target_id uuid not null,
  label text not null,
  input_format text not null check (input_format in ('csv','sdf')),
  input_filename text not null,
  input_checksum_sha256 text not null check (input_checksum_sha256 ~ '^[0-9a-f]{64}$'),
  receptor_snapshot jsonb not null default '{}'::jsonb,
  parameters jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued','validating','running','completed','failed','cancelled','review_required')),
  total_ligands integer not null default 0 check (total_ligands >= 0),
  validated_ligands integer not null default 0 check (validated_ligands >= 0),
  completed_ligands integer not null default 0 check (completed_ligands >= 0),
  failed_ligands integer not null default 0 check (failed_ligands >= 0),
  started_at timestamptz,
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,organisation_id),
  foreign key(programme_id,organisation_id)
    references public.programmes(id,organisation_id) on delete set null (programme_id),
  foreign key(target_id,organisation_id)
    references public.targets(id,organisation_id) on delete restrict
);

create table if not exists public.screening_batch_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  batch_id uuid not null,
  ordinal integer not null check (ordinal > 0),
  ligand_label text not null,
  submitted_smiles text,
  canonical_smiles text,
  inchikey text,
  molecular_formula text,
  molecular_weight numeric,
  clogp numeric,
  tpsa numeric,
  validation_status text not null default 'pending' check (validation_status in ('pending','valid','invalid','duplicate')),
  validation_message text,
  execution_status text not null default 'pending' check (execution_status in ('pending','queued','running','completed','failed','skipped')),
  screening_job_id uuid references public.screening_jobs(id) on delete set null,
  affinity_kcal numeric,
  promoted_candidate_id uuid references public.scientific_candidates(id) on delete set null,
  raw_record jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(batch_id,ordinal),
  foreign key(batch_id,organisation_id)
    references public.screening_batches(id,organisation_id) on delete cascade
);

create index if not exists screening_batches_org_status_idx
  on public.screening_batches(organisation_id,status,created_at desc);
create index if not exists screening_batch_items_org_batch_rank_idx
  on public.screening_batch_items(organisation_id,batch_id,affinity_kcal asc);
create index if not exists screening_batch_items_org_execution_idx
  on public.screening_batch_items(organisation_id,execution_status,created_at);

alter table public.screening_batches enable row level security;
alter table public.screening_batch_items enable row level security;
create policy screening_batches_member_read on public.screening_batches
  for select to authenticated using (private.is_org_member(organisation_id));
create policy screening_batches_researcher_insert on public.screening_batches
  for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy screening_batches_researcher_update on public.screening_batches
  for update to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy screening_batches_admin_delete on public.screening_batches
  for delete to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
create policy screening_batch_items_member_read on public.screening_batch_items
  for select to authenticated using (private.is_org_member(organisation_id));
create policy screening_batch_items_researcher_insert on public.screening_batch_items
  for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy screening_batch_items_researcher_update on public.screening_batch_items
  for update to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']))
  with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy screening_batch_items_admin_delete on public.screening_batch_items
  for delete to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));

grant select,insert,update,delete on public.screening_batches,public.screening_batch_items to authenticated;
create trigger screening_batches_updated_at before update on public.screening_batches
  for each row execute function public.set_updated_at();
create trigger screening_batch_items_updated_at before update on public.screening_batch_items
  for each row execute function public.set_updated_at();

-- The system audit stream captures candidate/artifact review transitions and batch lifecycle changes.
drop trigger if exists audit_screening_batches_changes on public.screening_batches;
create trigger audit_screening_batches_changes after insert or update or delete
  on public.screening_batches for each row execute function private.capture_research_audit_event();
drop trigger if exists audit_screening_batch_items_changes on public.screening_batch_items;
create trigger audit_screening_batch_items_changes after insert or update or delete
  on public.screening_batch_items for each row execute function private.capture_research_audit_event();
