alter table public.targets
  add column if not exists prepared_receptor_storage_path text,
  add column if not exists prepared_receptor_sha256 text,
  add column if not exists prepared_receptor_manifest jsonb not null default '{}'::jsonb;

alter table public.targets
  add constraint targets_prepared_receptor_sha256_format
  check (prepared_receptor_sha256 is null or prepared_receptor_sha256 ~ '^[0-9a-f]{64}$');

comment on column public.targets.prepared_receptor_storage_path is
  'Private scientific-artifacts object path for the current target-specific prepared receptor PDBQT.';
comment on column public.targets.prepared_receptor_sha256 is
  'SHA-256 digest of the exact prepared receptor PDBQT bytes.';
comment on column public.targets.prepared_receptor_manifest is
  'Immutable-input provenance manifest: source structure, selected chain, sequence compatibility, preparation engine/version, pocket evidence, grid parameters and timestamps.';
