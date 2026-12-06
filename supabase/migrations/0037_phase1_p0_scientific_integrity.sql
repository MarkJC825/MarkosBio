-- Phase 1 P0 scientific integrity schema.
alter table public.programmes
  alter column disease_area drop not null,
  add column if not exists research_methodology text,
  add column if not exists research_objectives text,
  add column if not exists research_questions text,
  add column if not exists research_hypothesis text;
alter table public.programmes
  add constraint programmes_research_methodology_check
  check (research_methodology is null or research_methodology in (
    'literature_investigation','computational_drug_discovery','experimental_drug_discovery',
    'vaccine_immunoinformatics','natural_product_investigation','combined_computational_experimental'
  ));
alter table public.screening_jobs
  add column if not exists compound_id uuid,
  add column if not exists receptor_sha256 text,
  add column if not exists ligand_sha256 text,
  add column if not exists grid_center jsonb,
  add column if not exists grid_size jsonb,
  add column if not exists exhaustiveness integer,
  add column if not exists random_seed integer,
  add column if not exists top_affinity_kcal numeric,
  add column if not exists ranked_modes jsonb not null default '[]'::jsonb,
  add column if not exists docked_poses_pdbqt text,
  add column if not exists execution_source text,
  add column if not exists engine_name text,
  add column if not exists engine_version text,
  add column if not exists runtime_seconds numeric,
  add column if not exists structure_accession text,
  add column if not exists receptor_chain text,
  add column if not exists structure_suitability jsonb not null default '{}'::jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'screening_jobs_compound_same_org_fk') then
    alter table public.screening_jobs add constraint screening_jobs_compound_same_org_fk
    foreign key (compound_id, organisation_id) references public.compounds(id, organisation_id)
    on delete set null (compound_id);
  end if;
end $$;
create index if not exists screening_jobs_org_compound_created_idx
  on public.screening_jobs(organisation_id, compound_id, created_at desc);
create index if not exists compounds_org_inchikey_idx
  on public.compounds(organisation_id, upper(inchikey))
  where inchikey is not null and length(trim(inchikey)) > 0;
create index if not exists compounds_org_canonical_smiles_idx
  on public.compounds(organisation_id, canonical_smiles)
  where canonical_smiles is not null and length(trim(canonical_smiles)) > 0;
comment on column public.screening_jobs.execution_source is
  'Execution provenance; planned records must not claim executed_in_markos_bio.';
comment on column public.screening_jobs.docked_poses_pdbqt is
  'Exact pose output from computational execution; not experimental evidence.';
comment on column public.programmes.research_methodology is
  'Primary research workflow classification, independent of target or compound selection.';