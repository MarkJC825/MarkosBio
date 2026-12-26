-- Repair automated programme batches where registry identity reuse was
-- incorrectly recorded as a duplicate. Only promote rows when the submitted
-- compound_id resolves in the same workspace and RDKit's InChIKey or canonical
-- isomeric SMILES exactly matches that registry record. True within-batch
-- duplicates and invalid structures remain excluded.
with repairable as (
  select
    item.id,
    item.batch_id,
    item.organisation_id
  from public.screening_batch_items item
  join public.screening_batches batch
    on batch.id = item.batch_id
   and batch.organisation_id = item.organisation_id
  join public.compounds compound
    on compound.id = item.compound_id
   and compound.organisation_id = item.organisation_id
  where batch.parameters ->> 'preparation_mode' = 'automated_programme'
    and item.validation_status = 'duplicate'
    and item.validation_message = 'existing_registry'
    and item.raw_record ->> 'duplicate_scope' = 'existing_registry'
    and coalesce(item.raw_record ->> 'duplicate_of_row_id', '') = ''
    and (
      (
        nullif(item.inchikey, '') is not null
        and nullif(compound.inchikey, '') is not null
        and item.inchikey = compound.inchikey
      )
      or
      (
        nullif(item.canonical_smiles, '') is not null
        and nullif(compound.canonical_smiles, '') is not null
        and item.canonical_smiles = compound.canonical_smiles
      )
    )
)
update public.screening_batch_items item
set
  validation_status = 'valid',
  validation_message = 'existing_registry_identity_reused',
  raw_record = coalesce(item.raw_record, '{}'::jsonb) || jsonb_build_object(
    'rdkit_reported_status', 'duplicate',
    'registry_identity_reused', true
  )
from repairable
where item.id = repairable.id
  and item.organisation_id = repairable.organisation_id;

-- Reconcile aggregate counts for affected automated batches from their
-- persisted item-level validation state.
update public.screening_batches batch
set
  validated_ligands = counts.valid_count,
  failed_ligands = counts.invalid_count + counts.duplicate_count
from (
  select
    item.batch_id,
    item.organisation_id,
    count(*) filter (where item.validation_status = 'valid')::integer as valid_count,
    count(*) filter (where item.validation_status = 'invalid')::integer as invalid_count,
    count(*) filter (where item.validation_status = 'duplicate')::integer as duplicate_count
  from public.screening_batch_items item
  group by item.batch_id, item.organisation_id
) counts
where batch.id = counts.batch_id
  and batch.organisation_id = counts.organisation_id
  and batch.parameters ->> 'preparation_mode' = 'automated_programme'
  and exists (
    select 1
    from public.screening_batch_items item
    where item.batch_id = batch.id
      and item.organisation_id = batch.organisation_id
      and item.raw_record ->> 'registry_identity_reused' = 'true'
  );
