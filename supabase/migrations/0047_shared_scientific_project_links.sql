-- 0047: shared scientific record identity, project links and workflow provenance
-- Discipline-specific registers remain authoritative. Add explicit tenant-safe links.

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('assay_results','assay_results_id_organisation_id_key'),
    ('candidate_assessments','candidate_assessments_id_organisation_id_key'),
    ('screening_results','screening_results_id_organisation_id_key'),
    ('research_files','research_files_id_organisation_id_key'),
    ('molecular_analyses','molecular_analyses_id_organisation_id_key')
  ) AS x(table_name,constraint_name)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=format('public.%I',r.table_name)::regclass AND conname=r.constraint_name) THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I UNIQUE (id, organisation_id)',r.table_name,r.constraint_name);
    END IF;
  END LOOP;
END $$;

ALTER TABLE public.scientific_engine_jobs ADD COLUMN IF NOT EXISTS project_id uuid, ADD COLUMN IF NOT EXISTS workflow_step_id uuid;
ALTER TABLE public.research_artifacts ADD COLUMN IF NOT EXISTS project_id uuid, ADD COLUMN IF NOT EXISTS workflow_step_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.scientific_engine_jobs'::regclass AND conname='scientific_engine_jobs_project_same_org_fk') THEN
    ALTER TABLE public.scientific_engine_jobs ADD CONSTRAINT scientific_engine_jobs_project_same_org_fk FOREIGN KEY (project_id,organisation_id) REFERENCES public.research_projects(id,organisation_id) ON DELETE SET NULL (project_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.scientific_engine_jobs'::regclass AND conname='scientific_engine_jobs_step_same_org_fk') THEN
    ALTER TABLE public.scientific_engine_jobs ADD CONSTRAINT scientific_engine_jobs_step_same_org_fk FOREIGN KEY (workflow_step_id,organisation_id) REFERENCES public.scientific_workflow_steps(id,organisation_id) ON DELETE SET NULL (workflow_step_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.research_artifacts'::regclass AND conname='research_artifacts_project_same_org_fk') THEN
    ALTER TABLE public.research_artifacts ADD CONSTRAINT research_artifacts_project_same_org_fk FOREIGN KEY (project_id,organisation_id) REFERENCES public.research_projects(id,organisation_id) ON DELETE SET NULL (project_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.research_artifacts'::regclass AND conname='research_artifacts_step_same_org_fk') THEN
    ALTER TABLE public.research_artifacts ADD CONSTRAINT research_artifacts_step_same_org_fk FOREIGN KEY (workflow_step_id,organisation_id) REFERENCES public.scientific_workflow_steps(id,organisation_id) ON DELETE SET NULL (workflow_step_id);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS scientific_engine_jobs_one_per_workflow_step_idx ON public.scientific_engine_jobs(workflow_step_id) WHERE workflow_step_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS scientific_engine_jobs_project_created_idx ON public.scientific_engine_jobs(organisation_id,project_id,created_at DESC) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS research_artifacts_project_created_idx ON public.research_artifacts(organisation_id,project_id,created_at DESC) WHERE project_id IS NOT NULL;

CREATE OR REPLACE FUNCTION private.guard_scientific_job_project_context()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_project_id uuid;
BEGIN
  IF NEW.workflow_step_id IS NOT NULL THEN
    SELECT i.project_id INTO v_project_id
    FROM public.scientific_workflow_steps s
    JOIN public.scientific_workflow_instances i ON i.id=s.workflow_instance_id AND i.organisation_id=s.organisation_id
    WHERE s.id=NEW.workflow_step_id AND s.organisation_id=NEW.organisation_id;
    IF v_project_id IS NULL THEN RAISE EXCEPTION 'Workflow step must belong to a project in the same organisation'; END IF;
    IF NEW.project_id IS NOT NULL AND NEW.project_id IS DISTINCT FROM v_project_id THEN RAISE EXCEPTION 'Engine job project does not match the workflow step project'; END IF;
    NEW.project_id := v_project_id;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS scientific_engine_jobs_guard_project_context ON public.scientific_engine_jobs;
CREATE TRIGGER scientific_engine_jobs_guard_project_context BEFORE INSERT OR UPDATE OF project_id,workflow_step_id,organisation_id ON public.scientific_engine_jobs FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_job_project_context();

CREATE OR REPLACE FUNCTION private.guard_research_artifact_project_context()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_project_id uuid; v_step_id uuid;
BEGIN
  IF NEW.source_engine_job_id IS NOT NULL THEN
    SELECT project_id,workflow_step_id INTO v_project_id,v_step_id FROM public.scientific_engine_jobs WHERE id=NEW.source_engine_job_id AND organisation_id=NEW.organisation_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Artifact source engine job must belong to the same organisation'; END IF;
    IF NEW.project_id IS NOT NULL AND NEW.project_id IS DISTINCT FROM v_project_id THEN RAISE EXCEPTION 'Artifact project does not match its source engine job'; END IF;
    IF NEW.workflow_step_id IS NOT NULL AND NEW.workflow_step_id IS DISTINCT FROM v_step_id THEN RAISE EXCEPTION 'Artifact workflow step does not match its source engine job'; END IF;
    NEW.project_id := v_project_id; NEW.workflow_step_id := v_step_id;
  END IF;
  IF NEW.workflow_step_id IS NOT NULL THEN
    SELECT i.project_id INTO v_project_id
    FROM public.scientific_workflow_steps s
    JOIN public.scientific_workflow_instances i ON i.id=s.workflow_instance_id AND i.organisation_id=s.organisation_id
    WHERE s.id=NEW.workflow_step_id AND s.organisation_id=NEW.organisation_id;
    IF v_project_id IS NULL OR (NEW.project_id IS NOT NULL AND NEW.project_id IS DISTINCT FROM v_project_id) THEN RAISE EXCEPTION 'Artifact project must match its workflow step project'; END IF;
    NEW.project_id := v_project_id;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS research_artifacts_guard_project_context ON public.research_artifacts;
CREATE TRIGGER research_artifacts_guard_project_context BEFORE INSERT OR UPDATE OF project_id,workflow_step_id,source_engine_job_id,organisation_id ON public.research_artifacts FOR EACH ROW EXECUTE FUNCTION private.guard_research_artifact_project_context();

CREATE TABLE IF NOT EXISTS public.research_project_record_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  workflow_step_id uuid,
  record_type text NOT NULL CHECK (record_type IN ('programme','disease_investigation','target','compound','evidence_source','biological_record','pathogen_variant','vaccine_record','immunoinformatics_analysis','diagnostic_record','experiment','assay_result','screening_job','screening_result','candidate_assessment','scientific_candidate','scientific_engine_job','research_artifact','research_file','molecular_analysis')),
  record_id uuid NOT NULL,
  record_label text NOT NULL CHECK (length(trim(record_label)) BETWEEN 1 AND 240),
  record_version_id uuid,
  relationship text NOT NULL DEFAULT 'associated_with' CHECK (relationship IN ('associated_with','input_to','output_of','supports','contradicts','derived_from','measured_in','tests','reviewed_in','supersedes')),
  rationale text,
  linked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  programme_record_id uuid, disease_investigation_id uuid, target_id uuid, compound_id uuid, evidence_source_id uuid,
  biological_record_id uuid, pathogen_variant_id uuid, vaccine_record_id uuid, immunoinformatics_analysis_id uuid,
  diagnostic_record_id uuid, experiment_id uuid, assay_result_id uuid, screening_job_id uuid, screening_result_id uuid,
  candidate_assessment_id uuid, scientific_candidate_id uuid, scientific_engine_job_id uuid, research_artifact_id uuid,
  research_file_id uuid, molecular_analysis_id uuid,
  CONSTRAINT research_project_record_links_project_same_org_fk FOREIGN KEY (project_id,organisation_id) REFERENCES public.research_projects(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_step_same_org_fk FOREIGN KEY (workflow_step_id,organisation_id) REFERENCES public.scientific_workflow_steps(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_version_same_org_fk FOREIGN KEY (record_version_id,organisation_id) REFERENCES public.record_versions(id,organisation_id) ON DELETE SET NULL (record_version_id),
  CONSTRAINT research_project_record_links_programme_fk FOREIGN KEY (programme_record_id,organisation_id) REFERENCES public.programmes(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_investigation_fk FOREIGN KEY (disease_investigation_id,organisation_id) REFERENCES public.disease_investigations(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_target_fk FOREIGN KEY (target_id,organisation_id) REFERENCES public.targets(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_compound_fk FOREIGN KEY (compound_id,organisation_id) REFERENCES public.compounds(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_evidence_fk FOREIGN KEY (evidence_source_id,organisation_id) REFERENCES public.evidence_sources(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_biological_fk FOREIGN KEY (biological_record_id,organisation_id) REFERENCES public.biological_records(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_variant_fk FOREIGN KEY (pathogen_variant_id,organisation_id) REFERENCES public.pathogen_variants(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_vaccine_fk FOREIGN KEY (vaccine_record_id,organisation_id) REFERENCES public.vaccine_research_records(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_immunoinformatics_fk FOREIGN KEY (immunoinformatics_analysis_id,organisation_id) REFERENCES public.immunoinformatics_analyses(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_diagnostic_fk FOREIGN KEY (diagnostic_record_id,organisation_id) REFERENCES public.diagnostic_research_records(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_experiment_fk FOREIGN KEY (experiment_id,organisation_id) REFERENCES public.experiments(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_assay_fk FOREIGN KEY (assay_result_id,organisation_id) REFERENCES public.assay_results(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_screen_job_fk FOREIGN KEY (screening_job_id,organisation_id) REFERENCES public.screening_jobs(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_screen_result_fk FOREIGN KEY (screening_result_id,organisation_id) REFERENCES public.screening_results(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_candidate_assessment_fk FOREIGN KEY (candidate_assessment_id,organisation_id) REFERENCES public.candidate_assessments(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_scientific_candidate_fk FOREIGN KEY (scientific_candidate_id,organisation_id) REFERENCES public.scientific_candidates(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_engine_job_fk FOREIGN KEY (scientific_engine_job_id,organisation_id) REFERENCES public.scientific_engine_jobs(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_artifact_fk FOREIGN KEY (research_artifact_id,organisation_id) REFERENCES public.research_artifacts(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_file_fk FOREIGN KEY (research_file_id,organisation_id) REFERENCES public.research_files(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_molecular_analysis_fk FOREIGN KEY (molecular_analysis_id,organisation_id) REFERENCES public.molecular_analyses(id,organisation_id) ON DELETE CASCADE,
  CONSTRAINT research_project_record_links_exactly_one_record_ck CHECK (num_nonnulls(programme_record_id,disease_investigation_id,target_id,compound_id,evidence_source_id,biological_record_id,pathogen_variant_id,vaccine_record_id,immunoinformatics_analysis_id,diagnostic_record_id,experiment_id,assay_result_id,screening_job_id,screening_result_id,candidate_assessment_id,scientific_candidate_id,scientific_engine_job_id,research_artifact_id,research_file_id,molecular_analysis_id)=1),
  CONSTRAINT research_project_record_links_record_identity_ck CHECK (
    (record_type='programme' AND record_id=programme_record_id) OR
    (record_type='disease_investigation' AND record_id=disease_investigation_id) OR
    (record_type='target' AND record_id=target_id) OR (record_type='compound' AND record_id=compound_id) OR
    (record_type='evidence_source' AND record_id=evidence_source_id) OR (record_type='biological_record' AND record_id=biological_record_id) OR
    (record_type='pathogen_variant' AND record_id=pathogen_variant_id) OR (record_type='vaccine_record' AND record_id=vaccine_record_id) OR
    (record_type='immunoinformatics_analysis' AND record_id=immunoinformatics_analysis_id) OR (record_type='diagnostic_record' AND record_id=diagnostic_record_id) OR
    (record_type='experiment' AND record_id=experiment_id) OR (record_type='assay_result' AND record_id=assay_result_id) OR
    (record_type='screening_job' AND record_id=screening_job_id) OR (record_type='screening_result' AND record_id=screening_result_id) OR
    (record_type='candidate_assessment' AND record_id=candidate_assessment_id) OR (record_type='scientific_candidate' AND record_id=scientific_candidate_id) OR
    (record_type='scientific_engine_job' AND record_id=scientific_engine_job_id) OR (record_type='research_artifact' AND record_id=research_artifact_id) OR
    (record_type='research_file' AND record_id=research_file_id) OR (record_type='molecular_analysis' AND record_id=molecular_analysis_id)
  ),
  CONSTRAINT research_project_record_links_project_record_key UNIQUE(project_id,record_type,record_id)
);

CREATE INDEX IF NOT EXISTS research_project_record_links_project_idx ON public.research_project_record_links(organisation_id,project_id,created_at DESC);
CREATE INDEX IF NOT EXISTS research_project_record_links_step_idx ON public.research_project_record_links(organisation_id,workflow_step_id,created_at DESC) WHERE workflow_step_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS research_project_record_links_record_idx ON public.research_project_record_links(organisation_id,record_type,record_id);

CREATE OR REPLACE FUNCTION private.guard_research_project_record_link()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_project_id uuid; v_entity_type text; v_entity_id uuid;
BEGIN
  IF NEW.workflow_step_id IS NOT NULL THEN
    SELECT i.project_id INTO v_project_id FROM public.scientific_workflow_steps s
    JOIN public.scientific_workflow_instances i ON i.id=s.workflow_instance_id AND i.organisation_id=s.organisation_id
    WHERE s.id=NEW.workflow_step_id AND s.organisation_id=NEW.organisation_id;
    IF v_project_id IS DISTINCT FROM NEW.project_id THEN RAISE EXCEPTION 'Linked workflow step must belong to the selected research project'; END IF;
  END IF;
  IF NEW.record_version_id IS NOT NULL THEN
    SELECT entity_type,entity_id INTO v_entity_type,v_entity_id FROM public.record_versions
    WHERE id=NEW.record_version_id AND organisation_id=NEW.organisation_id;
    IF NOT FOUND OR v_entity_id IS DISTINCT FROM NEW.record_id THEN RAISE EXCEPTION 'Pinned version must belong to the exact linked record'; END IF;
    IF v_entity_type IS DISTINCT FROM (CASE NEW.record_type
      WHEN 'programme' THEN 'programmes' WHEN 'disease_investigation' THEN 'disease_investigations'
      WHEN 'target' THEN 'targets' WHEN 'compound' THEN 'compounds' WHEN 'evidence_source' THEN 'evidence_sources'
      WHEN 'biological_record' THEN 'biological_records' WHEN 'pathogen_variant' THEN 'pathogen_variants'
      WHEN 'vaccine_record' THEN 'vaccine_research_records' WHEN 'immunoinformatics_analysis' THEN 'immunoinformatics_analyses'
      WHEN 'diagnostic_record' THEN 'diagnostic_research_records' WHEN 'experiment' THEN 'experiments'
      WHEN 'assay_result' THEN 'assay_results' WHEN 'screening_job' THEN 'screening_jobs'
      WHEN 'screening_result' THEN 'screening_results' WHEN 'candidate_assessment' THEN 'candidate_assessments'
      WHEN 'scientific_candidate' THEN 'scientific_candidates' WHEN 'scientific_engine_job' THEN 'scientific_engine_jobs'
      WHEN 'research_artifact' THEN 'research_artifacts' WHEN 'research_file' THEN 'research_files'
      WHEN 'molecular_analysis' THEN 'molecular_analyses' ELSE NULL END) THEN
      RAISE EXCEPTION 'Pinned version entity type does not match the linked record type';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS research_project_record_links_guard ON public.research_project_record_links;
CREATE TRIGGER research_project_record_links_guard BEFORE INSERT OR UPDATE ON public.research_project_record_links FOR EACH ROW EXECUTE FUNCTION private.guard_research_project_record_link();

ALTER TABLE public.research_project_record_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY research_project_record_links_member_read ON public.research_project_record_links FOR SELECT TO authenticated USING (private.is_org_member(organisation_id));
CREATE POLICY research_project_record_links_member_insert ON public.research_project_record_links FOR INSERT TO authenticated WITH CHECK (private.has_org_role(organisation_id,ARRAY['owner','admin','principal_investigator','researcher']));
CREATE POLICY research_project_record_links_member_update ON public.research_project_record_links FOR UPDATE TO authenticated USING (private.has_org_role(organisation_id,ARRAY['owner','admin','principal_investigator'])) WITH CHECK (private.has_org_role(organisation_id,ARRAY['owner','admin','principal_investigator']));
CREATE POLICY research_project_record_links_member_delete ON public.research_project_record_links FOR DELETE TO authenticated USING (private.has_org_role(organisation_id,ARRAY['owner','admin','principal_investigator']));

COMMENT ON TABLE public.research_project_record_links IS 'Typed, tenant-safe links from research projects and workflow steps to authoritative scientific records; no scientific payload duplication.';
COMMENT ON COLUMN public.scientific_engine_jobs.project_id IS 'Research project context for the job; inherited from workflow_step_id when supplied.';
COMMENT ON COLUMN public.research_artifacts.project_id IS 'Research project context inherited from the source engine job or workflow step.';
