-- Link pathogen-first screening manifests to the established RDKit/Vina execution lifecycle.
-- The composite uniqueness permits organisation-scoped foreign keys for bridge records.
alter table public.screening_batch_items
  add constraint screening_batch_items_id_organisation_id_key unique (id, organisation_id);

alter table public.batch_screening_runs
  add column if not exists execution_batch_id uuid;

alter table public.batch_screening_results
  add column if not exists screening_batch_item_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'batch_runs_execution_batch_same_org_fk') then
    alter table public.batch_screening_runs
      add constraint batch_runs_execution_batch_same_org_fk
      foreign key (execution_batch_id, organisation_id)
      references public.screening_batches(id, organisation_id)
      on delete set null (execution_batch_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'batch_results_screening_item_same_org_fk') then
    alter table public.batch_screening_results
      add constraint batch_results_screening_item_same_org_fk
      foreign key (screening_batch_item_id, organisation_id)
      references public.screening_batch_items(id, organisation_id)
      on delete set null (screening_batch_item_id);
  end if;
end $$;

create index if not exists batch_screening_runs_execution_batch_idx
  on public.batch_screening_runs(execution_batch_id)
  where execution_batch_id is not null;

create index if not exists batch_screening_results_execution_item_idx
  on public.batch_screening_results(screening_batch_item_id)
  where screening_batch_item_id is not null;
