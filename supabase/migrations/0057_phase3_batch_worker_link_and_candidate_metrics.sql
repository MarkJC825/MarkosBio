-- Link per-ligand batch records to the durable worker queue and preserve computed descriptors.
alter table public.screening_batch_items
  add column if not exists scientific_engine_job_id uuid references public.scientific_engine_jobs(id) on delete set null,
  add column if not exists compound_id uuid,
  add column if not exists completed_at timestamptz,
  add column if not exists worker_error text;
alter table public.screening_batch_items
  add constraint screening_batch_items_compound_same_org_fk
  foreign key(compound_id,organisation_id)
  references public.compounds(id,organisation_id) on delete set null (compound_id);
alter table public.screening_batch_items
  add constraint screening_batch_items_engine_job_same_org_fk
  foreign key(scientific_engine_job_id,organisation_id)
  references public.scientific_engine_jobs(id,organisation_id) on delete set null (scientific_engine_job_id);
create unique index if not exists screening_batch_items_engine_job_uidx
  on public.screening_batch_items(scientific_engine_job_id) where scientific_engine_job_id is not null;
create index if not exists screening_batch_items_compound_idx
  on public.screening_batch_items(organisation_id,compound_id);
