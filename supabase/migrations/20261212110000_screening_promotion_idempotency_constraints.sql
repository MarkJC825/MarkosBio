-- Enforce retry-safe promotion from a completed virtual screen.
-- Existing duplicate checks were clean when this migration was prepared.
-- These keys make the database, rather than a query-then-insert convention,
-- the final authority under concurrent promotion requests.

CREATE UNIQUE INDEX IF NOT EXISTS experiments_one_screening_source_design
  ON public.experiments (organisation_id, ((sample_manifest ->> 'sourceBatchResultId')))
  WHERE NULLIF(sample_manifest ->> 'sourceBatchResultId', '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS scientific_candidates_one_target_compound
  ON public.scientific_candidates (organisation_id, target_id, source_compound_id)
  WHERE source_compound_id IS NOT NULL AND target_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS candidate_assessments_one_screening_result
  ON public.candidate_assessments (organisation_id, ((evidence_summary ->> 'result_id')))
  WHERE NULLIF(evidence_summary ->> 'result_id', '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS dose_response_curves_one_simulated_experiment_provenance
  ON public.dose_response_curves (organisation_id, experiment_id, provenance_type)
  WHERE provenance_type IN ('simulated_tier2_qsar', 'simulated_tier4_parametric');

COMMENT ON INDEX public.experiments_one_screening_source_design IS
  'Prevents concurrent retries from creating duplicate assay designs for one screening result.';
COMMENT ON INDEX public.scientific_candidates_one_target_compound IS
  'Prevents duplicate organisation-scoped target/compound candidate records.';
COMMENT ON INDEX public.candidate_assessments_one_screening_result IS
  'Prevents duplicate assessments for one promoted screening result.';
COMMENT ON INDEX public.dose_response_curves_one_simulated_experiment_provenance IS
  'Prevents duplicate simulated dose-response curves for an experiment and provenance tier.';
