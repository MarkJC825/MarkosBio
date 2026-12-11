-- Unified evidence graph vocabulary. Legacy values remain accepted for
-- historical links; new UI writes use the canonical discovery entity names.
ALTER TABLE public.evidence_relationships
  DROP CONSTRAINT IF EXISTS evidence_relationships_source_type_check,
  DROP CONSTRAINT IF EXISTS evidence_relationships_target_type_check,
  DROP CONSTRAINT IF EXISTS evidence_relationships_relationship_check;

ALTER TABLE public.evidence_relationships
  ADD CONSTRAINT evidence_relationships_source_type_check CHECK (
    source_type IN (
      'biological_target','compound','screening_workflow','experiment',
      'dose_response_curve','literature_source','scientific_candidate',
      'programme','target','evidence','assay_observation','screen_job',
      'candidate_assessment','stage_gate','vaccine_candidate',
      'immunoinformatics_analysis','diagnostic_research','disease_investigation',
      'biological_record'
    )
  ),
  ADD CONSTRAINT evidence_relationships_target_type_check CHECK (
    target_type IN (
      'biological_target','compound','screening_workflow','experiment',
      'dose_response_curve','literature_source','scientific_candidate',
      'programme','target','evidence','assay_observation','screen_job',
      'candidate_assessment','stage_gate','vaccine_candidate',
      'immunoinformatics_analysis','diagnostic_research','disease_investigation',
      'biological_record'
    )
  ),
  ADD CONSTRAINT evidence_relationships_relationship_check CHECK (
    relationship IN ('supports','contradicts','contextualizes','derived_from','validates')
  );

UPDATE public.evidence_relationships
SET relationship='contextualizes'
WHERE relationship='informs';

CREATE INDEX IF NOT EXISTS evidence_relationships_programme_created_idx
  ON public.evidence_relationships (organisation_id, programme_id, created_at DESC);
