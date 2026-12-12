-- Correctly synchronize jobs that finish in review_required without entering running.
-- This includes unsupported engine adapters that are deliberately routed to review.

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_step_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE v_allowed boolean := false; v_job_status text; v_job_failure text;
BEGIN
  IF ROW(NEW.organisation_id,NEW.workflow_instance_id,NEW.step_key,NEW.title,NEW.discipline,
    NEW.step_type,NEW.definition_snapshot,NEW.depends_on,NEW.required_facts,NEW.optional_when,
    NEW.prerequisite_snapshot,NEW.created_at) IS DISTINCT FROM ROW(OLD.organisation_id,
    OLD.workflow_instance_id,OLD.step_key,OLD.title,OLD.discipline,OLD.step_type,
    OLD.definition_snapshot,OLD.depends_on,OLD.required_facts,OLD.optional_when,
    OLD.prerequisite_snapshot,OLD.created_at) THEN
    RAISE EXCEPTION 'Workflow step identity and definition snapshot are immutable';
  END IF;

  IF auth.uid() IS NULL THEN
    IF COALESCE(auth.jwt()->>'role','') <> 'service_role' THEN
      RAISE EXCEPTION 'Unauthenticated workflow step updates are not permitted';
    END IF;
    IF NEW.engine_job_id IS NULL OR NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN
      RAISE EXCEPTION 'The worker cannot create, replace or detach a workflow job link';
    END IF;
    IF ROW(NEW.organisation_id,NEW.workflow_instance_id,NEW.step_key,NEW.title,NEW.discipline,
      NEW.step_type,NEW.definition_snapshot,NEW.depends_on,NEW.required_facts,NEW.optional_when,
      NEW.prerequisite_snapshot,NEW.input_refs,NEW.engine_job_id,NEW.waiver_rationale,
      NEW.completed_by,NEW.completed_at,NEW.created_at,NEW.blocked_reasons)
      IS DISTINCT FROM ROW(OLD.organisation_id,OLD.workflow_instance_id,OLD.step_key,OLD.title,
      OLD.discipline,OLD.step_type,OLD.definition_snapshot,OLD.depends_on,OLD.required_facts,
      OLD.optional_when,OLD.prerequisite_snapshot,OLD.input_refs,OLD.engine_job_id,
      OLD.waiver_rationale,OLD.completed_by,OLD.completed_at,OLD.created_at,OLD.blocked_reasons) THEN
      RAISE EXCEPTION 'Worker updates may only advance the linked job lifecycle and append outputs';
    END IF;
    IF NEW.output_refs IS DISTINCT FROM OLD.output_refs AND NOT (NEW.output_refs @> OLD.output_refs) THEN
      RAISE EXCEPTION 'Worker output references must be append-only';
    END IF;
    SELECT j.status,j.failure_reason INTO v_job_status,v_job_failure
    FROM public.scientific_engine_jobs j
    WHERE j.id=NEW.engine_job_id AND j.organisation_id=NEW.organisation_id AND j.workflow_step_id=NEW.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Worker lifecycle update does not match the linked scientific job'; END IF;

    IF NEW.status='running' AND v_job_status='running' AND OLD.status IN ('queued','in_progress') THEN
      NEW.started_at:=COALESCE(OLD.started_at,pg_catalog.clock_timestamp()); NEW.failure_rationale:=NULL;
    ELSIF NEW.status='review_required' AND v_job_status IN ('succeeded','review_required')
      AND OLD.status IN ('running','queued','in_progress') THEN
      NEW.failure_rationale:=NULL;
    ELSIF NEW.status='failed' AND v_job_status='failed' AND OLD.status IN ('running','queued') THEN
      NEW.failure_rationale:=LEFT(COALESCE(NULLIF(pg_catalog.btrim(v_job_failure),''),
        'Scientific engine job failed after exhausting its retry policy.'),2000);
      IF pg_catalog.length(NEW.failure_rationale)<8 THEN RAISE EXCEPTION 'Worker failure must include a documented rationale'; END IF;
    ELSE
      RAISE EXCEPTION 'Worker transition is not supported by the linked job state (% -> %, job %)',
        OLD.status,NEW.status,v_job_status;
    END IF;
    RETURN NEW;
  END IF;

  -- Authenticated user transition rules remain unchanged from migration 0045.
  IF NOT private.is_org_member(NEW.organisation_id) THEN
    RAISE EXCEPTION 'You are not authorised to update this workflow step';
  END IF;
  IF OLD.status='waived' AND NEW.waiver_rationale IS DISTINCT FROM OLD.waiver_rationale THEN
    RAISE EXCEPTION 'A recorded waiver rationale is immutable';
  END IF;
  IF OLD.status='failed' AND NEW.failure_rationale IS DISTINCT FROM OLD.failure_rationale THEN
    RAISE EXCEPTION 'A recorded failure rationale is immutable';
  END IF;
  IF OLD.status='completed' AND NEW.output_refs IS DISTINCT FROM OLD.output_refs
    AND NOT (NEW.output_refs @> OLD.output_refs) THEN
    RAISE EXCEPTION 'Completed workflow outputs are append-only';
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status AND (
    NEW.completed_by IS DISTINCT FROM OLD.completed_by OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
    OR NEW.started_at IS DISTINCT FROM OLD.started_at OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.waiver_rationale IS DISTINCT FROM OLD.waiver_rationale
    OR NEW.failure_rationale IS DISTINCT FROM OLD.failure_rationale) THEN
    RAISE EXCEPTION 'Workflow step lifecycle metadata is system-managed';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF pg_trigger_depth()>1 AND NEW.status IN ('blocked','available','not_applicable') THEN RETURN NEW; END IF;
    IF NEW.status IN ('blocked','available','not_applicable') THEN
      RAISE EXCEPTION 'Workflow readiness states are calculated from dependencies and facts';
    END IF;
    IF OLD.engine_job_id IS NOT NULL AND OLD.status IN ('queued','running') THEN
      RAISE EXCEPTION 'A workflow step with an active engine job is advanced by the worker lifecycle';
    END IF;
    CASE OLD.status
      WHEN 'available' THEN v_allowed:=NEW.status IN ('in_progress','queued','waived');
      WHEN 'in_progress' THEN v_allowed:=NEW.status IN ('queued','running','review_required','completed','failed','waived');
      WHEN 'queued' THEN v_allowed:=NEW.status IN ('running','failed');
      WHEN 'running' THEN v_allowed:=NEW.status IN ('review_required','completed','failed');
      WHEN 'review_required' THEN v_allowed:=NEW.status IN ('completed','failed','in_progress');
      WHEN 'failed' THEN v_allowed:=NEW.status IN ('in_progress','waived');
      WHEN 'blocked' THEN v_allowed:=NEW.status='waived';
      ELSE v_allowed:=false;
    END CASE;
    IF NOT v_allowed THEN RAISE EXCEPTION 'Invalid workflow step transition: % -> %',OLD.status,NEW.status; END IF;
    IF NEW.status='waived' THEN
      IF pg_catalog.length(pg_catalog.btrim(COALESCE(NEW.waiver_rationale,'')))<8 THEN
        RAISE EXCEPTION 'A waiver requires a documented rationale of at least 8 characters';
      END IF;
      IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator']) THEN
        RAISE EXCEPTION 'Only an organisation owner, administrator or principal investigator may waive a step';
      END IF;
    ELSE
      IF NEW.step_type='review' AND NEW.status='completed' THEN
        IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator','reviewer']) THEN
          RAISE EXCEPTION 'Only an assigned reviewer or programme lead may complete a review step';
        END IF;
      ELSIF NEW.step_type='decision' AND NEW.status='completed' THEN
        IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator']) THEN
          RAISE EXCEPTION 'Only an organisation owner, administrator or principal investigator may complete a decision step';
        END IF;
      ELSIF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator','researcher']) THEN
        RAISE EXCEPTION 'Your organisation role cannot perform this workflow transition';
      END IF;
    END IF;
    IF NEW.status IN ('in_progress','queued','running','review_required','completed') THEN
      IF NEW.optional_when IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.scientific_workflow_facts WHERE organisation_id=NEW.organisation_id
          AND workflow_instance_id=NEW.workflow_instance_id AND fact_key=NEW.optional_when AND value IS TRUE
      ) THEN RAISE EXCEPTION 'This optional workflow step has not been established as applicable'; END IF;
      IF EXISTS (SELECT 1 FROM unnest(NEW.depends_on) deps(dependency)
        LEFT JOIN public.scientific_workflow_steps prerequisite ON prerequisite.organisation_id=NEW.organisation_id
          AND prerequisite.workflow_instance_id=NEW.workflow_instance_id AND prerequisite.step_key=deps.dependency
        WHERE prerequisite.id IS NULL OR prerequisite.status NOT IN ('completed','waived','not_applicable')) THEN
        RAISE EXCEPTION 'Workflow prerequisites are not complete';
      END IF;
      IF EXISTS (SELECT 1 FROM unnest(NEW.required_facts) reqs(required_fact)
        LEFT JOIN public.scientific_workflow_facts fact ON fact.organisation_id=NEW.organisation_id
          AND fact.workflow_instance_id=NEW.workflow_instance_id AND fact.fact_key=reqs.required_fact
        WHERE fact.id IS NULL OR fact.value IS NOT TRUE) THEN
        RAISE EXCEPTION 'Required workflow facts have not been established as true';
      END IF;
    END IF;
    IF NEW.status='completed' THEN
      IF pg_catalog.jsonb_array_length(NEW.output_refs)=0 THEN
        RAISE EXCEPTION 'A workflow step cannot be completed without at least one recorded output reference';
      END IF;
      NEW.completed_by:=auth.uid(); NEW.completed_at:=pg_catalog.clock_timestamp();
    ELSE NEW.completed_by:=NULL; NEW.completed_at:=NULL; END IF;
    IF NEW.status='failed' THEN
      IF pg_catalog.length(pg_catalog.btrim(COALESCE(NEW.failure_rationale,'')))<8 THEN
        RAISE EXCEPTION 'A failed workflow step requires a documented failure rationale of at least 8 characters';
      END IF;
    ELSE NEW.failure_rationale:=NULL; END IF;
    IF NEW.status IN ('in_progress','queued','running') THEN
      NEW.started_at:=COALESCE(OLD.started_at,pg_catalog.clock_timestamp());
    ELSE NEW.started_at:=OLD.started_at; END IF;
    IF NEW.status<>'waived' THEN NEW.waiver_rationale:=NULL; END IF;
  END IF;
  IF NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN
    IF NEW.engine_job_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.scientific_engine_jobs j
      WHERE j.id=NEW.engine_job_id AND j.organisation_id=NEW.organisation_id AND j.workflow_step_id=NEW.id) THEN
      RAISE EXCEPTION 'Workflow step may only link to a job submitted for that exact step';
    END IF;
    IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator','researcher']) THEN
      RAISE EXCEPTION 'Your organisation role cannot attach a scientific job';
    END IF;
  END IF;
  IF NEW.input_refs IS DISTINCT FROM OLD.input_refs OR NEW.output_refs IS DISTINCT FROM OLD.output_refs THEN
    IF NEW.step_type='review' THEN
      IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator','researcher','reviewer']) THEN
        RAISE EXCEPTION 'Your organisation role cannot attach review evidence';
      END IF;
    ELSIF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator','researcher']) THEN
      RAISE EXCEPTION 'Your organisation role cannot attach workflow inputs or outputs';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_scientific_workflow_step_update() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.sync_scientific_workflow_step_from_job()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_step public.scientific_workflow_steps%ROWTYPE; v_artifact_refs jsonb:='[]'::jsonb; v_output_refs jsonb;
BEGIN
  IF NEW.workflow_step_id IS NULL OR NEW.status NOT IN ('running','succeeded','review_required','failed') THEN RETURN NEW; END IF;
  SELECT * INTO v_step FROM public.scientific_workflow_steps s
  WHERE s.id=NEW.workflow_step_id AND s.organisation_id=NEW.organisation_id FOR UPDATE;
  IF NOT FOUND OR v_step.engine_job_id IS DISTINCT FROM NEW.id THEN RETURN NEW; END IF;
  IF NEW.status='running' AND v_step.status IN ('queued','in_progress') THEN
    UPDATE public.scientific_workflow_steps SET status='running'
    WHERE id=v_step.id AND organisation_id=v_step.organisation_id;
  ELSIF NEW.status IN ('succeeded','review_required') AND v_step.status IN ('running','queued','in_progress') THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'type','research_artifact','artifact_id',a.id,'label',a.label,'artifact_type',a.artifact_type,
      'checksum_sha256',a.checksum_sha256,'mime_type',a.mime_type,'storage_path',a.storage_path
    ) ORDER BY a.created_at,a.id),'[]'::jsonb) INTO v_artifact_refs
    FROM public.research_artifacts a WHERE a.organisation_id=NEW.organisation_id AND a.source_engine_job_id=NEW.id;
    v_output_refs:=COALESCE(v_step.output_refs,'[]'::jsonb)||pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('type','scientific_engine_job_result','job_id',NEW.id,
      'engine_key',NEW.engine_key,'job_status',NEW.status,'input_sha256',NEW.input_sha256,
      'engine_version',NEW.engine_version,'completed_at',NEW.completed_at))||v_artifact_refs;
    UPDATE public.scientific_workflow_steps SET status='review_required',output_refs=v_output_refs
    WHERE id=v_step.id AND organisation_id=v_step.organisation_id;
  ELSIF NEW.status='failed' AND v_step.status IN ('running','queued') THEN
    UPDATE public.scientific_workflow_steps SET status='failed',
      failure_rationale=LEFT(COALESCE(NULLIF(pg_catalog.btrim(NEW.failure_reason),''),
      'Scientific engine job failed after exhausting its retry policy.'),2000)
    WHERE id=v_step.id AND organisation_id=v_step.organisation_id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_scientific_workflow_step_from_job() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS scientific_engine_jobs_sync_workflow_step ON public.scientific_engine_jobs;
CREATE TRIGGER scientific_engine_jobs_sync_workflow_step AFTER UPDATE OF status ON public.scientific_engine_jobs
  FOR EACH ROW EXECUTE FUNCTION private.sync_scientific_workflow_step_from_job();
