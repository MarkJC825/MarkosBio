-- 0043: close remaining organisation-boundary gaps in scientific relationships.
--
-- RLS controls which rows a member can see. Composite foreign keys additionally
-- ensure that a row can only reference scientific records owned by its own
-- organisation. This migration covers legacy relationships not protected by
-- equivalent organisation-aware constraints.
--
-- Preflight checks deliberately fail closed. No existing cross-organisation
-- references were found when this migration was prepared.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.assay_results a
    JOIN public.compounds c ON c.id = a.compound_id
    WHERE a.compound_id IS NOT NULL AND a.organisation_id <> c.organisation_id
  ) THEN
    RAISE EXCEPTION 'Cross-organisation assay_results -> compounds references exist';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.assay_results a
    JOIN public.programmes p ON p.id = a.programme_id
    WHERE a.programme_id IS NOT NULL AND a.organisation_id <> p.organisation_id
  ) THEN
    RAISE EXCEPTION 'Cross-organisation assay_results -> programmes references exist';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.assay_results a
    JOIN public.targets t ON t.id = a.target_id
    WHERE a.target_id IS NOT NULL AND a.organisation_id <> t.organisation_id
  ) THEN
    RAISE EXCEPTION 'Cross-organisation assay_results -> targets references exist';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.evidence_relationships e
    JOIN public.record_versions v ON v.id = e.source_version_id
    WHERE e.source_version_id IS NOT NULL AND e.organisation_id <> v.organisation_id
  ) THEN
    RAISE EXCEPTION 'Cross-organisation evidence_relationships source-version references exist';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.evidence_relationships e
    JOIN public.record_versions v ON v.id = e.target_version_id
    WHERE e.target_version_id IS NOT NULL AND e.organisation_id <> v.organisation_id
  ) THEN
    RAISE EXCEPTION 'Cross-organisation evidence_relationships target-version references exist';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.evidence_sources e
    JOIN public.programmes p ON p.id = e.programme_id
    WHERE e.programme_id IS NOT NULL AND e.organisation_id <> p.organisation_id
  ) THEN
    RAISE EXCEPTION 'Cross-organisation evidence_sources -> programmes references exist';
  END IF;
END;
$$;

-- A composite unique key is required so evidence relationships can pin a
-- record version and its organisation in one declarative constraint.
ALTER TABLE public.record_versions
  ADD CONSTRAINT record_versions_id_org_unique UNIQUE (id, organisation_id);

-- Index referencing keys in tenant-key order for FK checks and joins.
CREATE INDEX IF NOT EXISTS assay_results_compound_org_idx
  ON public.assay_results (compound_id, organisation_id)
  WHERE compound_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS assay_results_programme_org_idx
  ON public.assay_results (programme_id, organisation_id)
  WHERE programme_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS assay_results_target_org_idx
  ON public.assay_results (target_id, organisation_id)
  WHERE target_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS evidence_relationships_source_version_org_idx
  ON public.evidence_relationships (source_version_id, organisation_id)
  WHERE source_version_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS evidence_relationships_target_version_org_idx
  ON public.evidence_relationships (target_version_id, organisation_id)
  WHERE target_version_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS evidence_sources_programme_org_idx
  ON public.evidence_sources (programme_id, organisation_id)
  WHERE programme_id IS NOT NULL;

-- Replace globally-scoped references with organisation-aware constraints.
ALTER TABLE public.assay_results
  DROP CONSTRAINT IF EXISTS assay_results_compound_id_fkey,
  DROP CONSTRAINT IF EXISTS assay_results_programme_id_fkey,
  DROP CONSTRAINT IF EXISTS assay_results_target_id_fkey,
  ADD CONSTRAINT assay_results_compound_same_org_fk
    FOREIGN KEY (compound_id, organisation_id)
    REFERENCES public.compounds (id, organisation_id)
    ON DELETE SET NULL (compound_id) NOT VALID,
  ADD CONSTRAINT assay_results_programme_same_org_fk
    FOREIGN KEY (programme_id, organisation_id)
    REFERENCES public.programmes (id, organisation_id)
    ON DELETE SET NULL (programme_id) NOT VALID,
  ADD CONSTRAINT assay_results_target_same_org_fk
    FOREIGN KEY (target_id, organisation_id)
    REFERENCES public.targets (id, organisation_id)
    ON DELETE SET NULL (target_id) NOT VALID;

ALTER TABLE public.evidence_relationships
  DROP CONSTRAINT IF EXISTS evidence_relationships_source_version_id_fkey,
  DROP CONSTRAINT IF EXISTS evidence_relationships_target_version_id_fkey,
  ADD CONSTRAINT evidence_relationships_source_version_same_org_fk
    FOREIGN KEY (source_version_id, organisation_id)
    REFERENCES public.record_versions (id, organisation_id)
    ON DELETE SET NULL (source_version_id) NOT VALID,
  ADD CONSTRAINT evidence_relationships_target_version_same_org_fk
    FOREIGN KEY (target_version_id, organisation_id)
    REFERENCES public.record_versions (id, organisation_id)
    ON DELETE SET NULL (target_version_id) NOT VALID;

ALTER TABLE public.evidence_sources
  DROP CONSTRAINT IF EXISTS evidence_sources_programme_id_fkey,
  ADD CONSTRAINT evidence_sources_programme_same_org_fk
    FOREIGN KEY (programme_id, organisation_id)
    REFERENCES public.programmes (id, organisation_id)
    ON DELETE SET NULL (programme_id) NOT VALID;

-- Validate existing rows after the new constraints protect all new writes.
ALTER TABLE public.assay_results
  VALIDATE CONSTRAINT assay_results_compound_same_org_fk;
ALTER TABLE public.assay_results
  VALIDATE CONSTRAINT assay_results_programme_same_org_fk;
ALTER TABLE public.assay_results
  VALIDATE CONSTRAINT assay_results_target_same_org_fk;
ALTER TABLE public.evidence_relationships
  VALIDATE CONSTRAINT evidence_relationships_source_version_same_org_fk;
ALTER TABLE public.evidence_relationships
  VALIDATE CONSTRAINT evidence_relationships_target_version_same_org_fk;
ALTER TABLE public.evidence_sources
  VALIDATE CONSTRAINT evidence_sources_programme_same_org_fk;

COMMENT ON CONSTRAINT assay_results_compound_same_org_fk ON public.assay_results IS
  'An assay result may only reference a compound owned by the same organisation.';
COMMENT ON CONSTRAINT assay_results_programme_same_org_fk ON public.assay_results IS
  'An assay result may only reference a programme owned by the same organisation.';
COMMENT ON CONSTRAINT assay_results_target_same_org_fk ON public.assay_results IS
  'An assay result may only reference a target owned by the same organisation.';
COMMENT ON CONSTRAINT evidence_relationships_source_version_same_org_fk ON public.evidence_relationships IS
  'An evidence relationship source version must belong to the same organisation.';
COMMENT ON CONSTRAINT evidence_relationships_target_version_same_org_fk ON public.evidence_relationships IS
  'An evidence relationship target version must belong to the same organisation.';
COMMENT ON CONSTRAINT evidence_sources_programme_same_org_fk ON public.evidence_sources IS
  'An evidence source may only be scoped to a programme owned by the same organisation.';
