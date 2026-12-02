-- Allow the reproducible ligand-preparation pipeline to register its PDBQT output.
-- Existing artifact types and records remain unchanged.
ALTER TABLE public.research_artifacts
  DROP CONSTRAINT IF EXISTS research_artifacts_artifact_type_check;

ALTER TABLE public.research_artifacts
  ADD CONSTRAINT research_artifacts_artifact_type_check
  CHECK (artifact_type = ANY (ARRAY[
    'protein_structure',
    'docking_pose',
    'md_trajectory',
    'md_analysis',
    'epitope_shortlist',
    'candidate_report',
    'experimental_dataset',
    'protocol',
    'assay_output',
    'ligand_pdbqt',
    'other'
  ]::text[]));
