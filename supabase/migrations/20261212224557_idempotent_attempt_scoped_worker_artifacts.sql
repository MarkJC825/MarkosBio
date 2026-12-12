-- Make artifact persistence idempotent per job and storage object, while preserving
-- separate outputs from different worker attempts.
CREATE UNIQUE INDEX IF NOT EXISTS research_artifacts_job_storage_uidx
  ON public.research_artifacts(source_engine_job_id,storage_path)
  WHERE source_engine_job_id IS NOT NULL AND storage_path IS NOT NULL;

DO $patch$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
BEGIN
  v_definition := pg_catalog.pg_get_functiondef(
    'private.sync_scientific_workflow_step_from_job()'::regprocedure
  );
  v_old := $old$WHERE a.organisation_id=NEW.organisation_id AND a.source_engine_job_id=NEW.id;$old$;
  v_new := $new$WHERE a.organisation_id=NEW.organisation_id
      AND a.source_engine_job_id=NEW.id
      AND (
        a.metadata->>'attempt_count'=NEW.attempt_count::text
        OR (a.metadata->>'attempt_count' IS NULL AND NEW.attempt_count=1)
      );$new$;
  IF pg_catalog.strpos(v_definition,v_old)=0 THEN
    RAISE EXCEPTION 'Could not locate current-attempt artifact selection in workflow synchronizer';
  END IF;
  EXECUTE pg_catalog.replace(v_definition,v_old,v_new);
END;
$patch$;

COMMENT ON INDEX public.research_artifacts_job_storage_uidx IS
  'Makes worker artifact-row persistence idempotent for a job and attempt-scoped storage object.';
