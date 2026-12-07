-- Persist molecular-analysis outputs and keep the schema change reproducible.
alter table public.molecular_analyses
  add column if not exists programme_id uuid,
  add column if not exists fingerprint jsonb not null default '{}'::jsonb,
  add column if not exists depiction_storage_path text,
  add column if not exists conformer_storage_path text,
  add column if not exists ligand_pdbqt_storage_path text,
  add column if not exists conformer_parameters jsonb not null default '{}'::jsonb,
  add column if not exists artifact_manifest jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'molecular_analyses_programme_org_fk'
      and conrelid = 'public.molecular_analyses'::regclass
  ) then
    alter table public.molecular_analyses
      add constraint molecular_analyses_programme_org_fk
      foreign key (programme_id, organisation_id)
      references public.programmes(id, organisation_id)
      on delete set null (programme_id);
  end if;
end $$;

create index if not exists molecular_analyses_input_hash_idx
  on public.molecular_analyses (organisation_id, input_sha256, created_at desc);
create index if not exists molecular_analyses_programme_idx
  on public.molecular_analyses (organisation_id, programme_id, created_at desc);
