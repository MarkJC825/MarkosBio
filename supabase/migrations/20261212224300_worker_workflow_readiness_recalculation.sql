-- Worker lifecycle transitions must update workflow-instance status and downstream readiness.
-- Patch the installed functions using pg_get_functiondef so the migration preserves
-- the current hardened workflow logic while extending the trusted service path.

DO $patch$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
BEGIN
  v_definition := pg_catalog.pg_get_functiondef(
    'private.recompute_scientific_workflow_readiness(uuid,uuid)'::regprocedure
  );
  v_old := $old$IF auth.uid() IS NULL OR NOT private.has_org_role(
    p_organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']
  ) THEN$old$;
  v_new := $new$IF NOT (
    (auth.uid() IS NOT NULL AND private.has_org_role(
      p_organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']
    ))
    OR (auth.uid() IS NULL AND COALESCE(auth.jwt()->>'role','')='service_role')
  ) THEN$new$;
  IF pg_catalog.strpos(v_definition,v_old)=0 THEN
    RAISE EXCEPTION 'Could not locate workflow readiness authorization guard';
  END IF;
  EXECUTE pg_catalog.replace(v_definition,v_old,v_new);

  v_definition := pg_catalog.pg_get_functiondef(
    'private.guard_scientific_workflow_step_update()'::regprocedure
  );
  v_old := $old$    IF NEW.engine_job_id IS NULL OR NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN$old$;
  v_new := $new$    IF pg_trigger_depth()>1 AND NEW.status IN ('blocked','available','not_applicable') THEN
      IF (to_jsonb(NEW) - ARRAY['status','blocked_reasons','updated_at'])
         IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','blocked_reasons','updated_at']) THEN
        RAISE EXCEPTION 'Worker readiness recomputation may only update calculated readiness fields';
      END IF;
      RETURN NEW;
    END IF;
    IF NEW.engine_job_id IS NULL OR NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN$new$;
  IF pg_catalog.strpos(v_definition,v_old)=0 THEN
    RAISE EXCEPTION 'Could not locate worker step-guard insertion point';
  END IF;
  EXECUTE pg_catalog.replace(v_definition,v_old,v_new);

  v_definition := pg_catalog.pg_get_functiondef(
    'private.sync_scientific_workflow_step_from_job()'::regprocedure
  );
  v_old := $old$  RETURN NEW;
END;
$function$$old$;
  v_new := $new$  PERFORM private.recompute_scientific_workflow_readiness(
    NEW.organisation_id, v_step.workflow_instance_id
  );
  RETURN NEW;
END;
$function$$new$;
  IF pg_catalog.strpos(v_definition,v_old)=0 THEN
    RAISE EXCEPTION 'Could not locate worker workflow synchronization return point';
  END IF;
  EXECUTE pg_catalog.replace(v_definition,v_old,v_new);
END;
$patch$;
