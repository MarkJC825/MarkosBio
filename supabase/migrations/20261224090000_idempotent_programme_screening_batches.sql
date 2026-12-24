-- Prevent concurrent requests from creating duplicate automated programme batches.
-- Historical batches are intentionally excluded; their provenance is retained.
create unique index if not exists screening_batches_automated_programme_identity_uidx
  on public.screening_batches (
    organisation_id,
    programme_id,
    target_id,
    input_checksum_sha256,
    (receptor_snapshot ->> 'receptor_sha256')
  )
  where parameters ->> 'preparation_mode' = 'automated_programme'
    and target_id is not null
    and programme_id is not null
    and input_checksum_sha256 is not null
    and receptor_snapshot ->> 'receptor_sha256' is not null;

comment on index public.screening_batches_automated_programme_identity_uidx is
  'Ensures one automated review batch per workspace, programme, target, exact compound-library checksum and receptor artifact checksum. Manual batches and historical records are preserved.';
