-- Enable IEDB MHC-I processing and MHC-NP worker job keys.
alter table public.scientific_engine_jobs
  drop constraint if exists scientific_engine_jobs_engine_key_check;
alter table public.scientific_engine_jobs
  add constraint scientific_engine_jobs_engine_key_check
  check (engine_key = any (array[
    'iedb_mhc', 'iedb_bcell', 'iedb_processing', 'iedb_mhcnp',
    'alphafold_retrieval', 'protein_structure_prediction',
    'autodock_vina', 'ligand_preparation', 'molecular_dynamics',
    'epitope_assessment', 'population_coverage', 'other'
  ]::text[]));
