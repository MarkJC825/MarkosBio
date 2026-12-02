-- P3/P4: align the artifact allow-list with the worker's emitted OpenMM trajectory type.
-- Keep prior artifact types valid and add the explicit molecular-dynamics trajectory type.
ALTER TABLE public.research_artifacts
  DROP CONSTRAINT IF EXISTS research_artifacts_artifact_type_check;

ALTER TABLE public.research_artifacts
  ADD CONSTRAINT research_artifacts_artifact_type_check
  CHECK (artifact_type = ANY (ARRAY[
    'protein_structure',
    'docking_pose',
    'md_trajectory',
    'molecular_dynamics_trajectory',
    'md_analysis',
    'epitope_shortlist',
    'candidate_report',
    'experimental_dataset',
    'protocol',
    'assay_output',
    'ligand_pdbqt',
    'other'
  ]::text[]));
