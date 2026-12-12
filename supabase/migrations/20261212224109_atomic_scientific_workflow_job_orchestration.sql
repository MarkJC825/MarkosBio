-- Atomic, tenant-safe orchestration between scientific engine jobs and workflow steps.
-- Workflow-linked jobs are submitted in one transaction. Worker state is mirrored
-- into the workflow, but a successful computation stops at review_required.

DROP INDEX IF EXISTS public.scientific_engine_jobs_one_per_workflow_step_idx;
CREATE UNIQUE INDEX scientific_engine_jobs_one_active_workflow_step_idx
  ON public.scientific_engine_jobs(workflow_step_id)
  WHERE workflow_step_id IS NOT NULL AND status IN ('queued','submitted','running');

DROP POLICY IF EXISTS scientific_engine_jobs_researcher_insert ON public.scientific_engine_jobs;
CREATE POLICY scientific_engine_jobs_researcher_insert ON public.scientific_engine_jobs
  FOR INSERT WITH CHECK (
    workflow_step_id IS NULL AND private.has_org_role(
      organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
    )
  );

CREATE OR REPLACE FUNCTION private.guard_scientific_engine_job_update()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    IF COALESCE(auth.jwt()->>'role','') <> 'service_role' THEN
      RAISE EXCEPTION 'Only the scientific worker service may update job execution state';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.workflow_step_id IS DISTINCT FROM OLD.workflow_step_id
     OR (OLD.workflow_step_id IS NOT NULL AND NEW.project_id IS DISTINCT FROM OLD.project_id) THEN
    RAISE EXCEPTION 'Scientific job workflow and project links are immutable';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.workflow_step_id IS NOT NULL OR OLD.status NOT IN ('queued','submitted')
       OR NEW.status <> 'cancelled' THEN
      RAISE EXCEPTION 'Authenticated users may only cancel standalone queued jobs';
    END IF;
    IF (to_jsonb(NEW) - ARRAY['status','completed_at','lease_owner','lease_expires_at','heartbeat_at','updated_at'])
       IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['status','completed_at','lease_owner','lease_expires_at','heartbeat_at','updated_at']) THEN
      RAISE EXCEPTION 'Job cancellation cannot modify scientific inputs or outputs';
    END IF;
    IF NEW.completed_at IS NULL OR NEW.lease_owner IS NOT NULL
       OR NEW.lease_expires_at IS NOT NULL OR NEW.heartbeat_at IS NOT NULL THEN
      RAISE EXCEPTION 'Cancelled jobs must be closed and have no active lease';
    END IF;
  ELSIF (to_jsonb(NEW) - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
    RAISE EXCEPTION 'Authenticated users cannot edit scientific job execution records';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_scientific_engine_job_update() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS scientific_engine_jobs_guard_update ON public.scientific_engine_jobs;
CREATE TRIGGER scientific_engine_jobs_guard_update BEFORE UPDATE ON public.scientific_engine_jobs
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_engine_job_update();

CREATE OR REPLACE FUNCTION private.submit_scientific_engine_job_for_workflow(
  p_organisation_id uuid, p_project_id uuid, p_workflow_step_id uuid,
  p_programme_id uuid, p_engine_key text, p_input_snapshot jsonb,
  p_parameters jsonb, p_idempotency_key text
)
RETURNS SETOF public.scientific_engine_jobs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_step public.scientific_workflow_steps%ROWTYPE;
  v_job public.scientific_engine_jobs%ROWTYPE;
  v_existing public.scientific_engine_jobs%ROWTYPE;
  v_project_programme_id uuid;
  v_programme_id uuid;
  v_key text;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    p_organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN RAISE EXCEPTION 'You are not authorised to submit scientific jobs in this organisation'; END IF;
  IF p_project_id IS NULL OR p_workflow_step_id IS NULL THEN
    RAISE EXCEPTION 'A research project and workflow step are required';
  END IF;
  IF COALESCE(p_engine_key,'') NOT IN (
    'iedb_mhc','iedb_bcell','iedb_processing','iedb_mhcnp','alphafold_retrieval',
    'protein_structure_prediction','autodock_vina','ligand_preparation',
    'molecular_dynamics','epitope_assessment','population_coverage','other'
  ) THEN RAISE EXCEPTION 'Unsupported scientific engine key'; END IF;
  IF pg_catalog.jsonb_typeof(COALESCE(p_input_snapshot,'{}'::jsonb)) <> 'object'
     OR pg_catalog.jsonb_typeof(COALESCE(p_parameters,'{}'::jsonb)) <> 'object' THEN
    RAISE EXCEPTION 'Scientific job inputs and parameters must be JSON objects';
  END IF;
  IF pg_catalog.octet_length(COALESCE(p_input_snapshot,'{}'::jsonb)::text) > 524288 THEN
    RAISE EXCEPTION 'Scientific job input exceeds the 512 KB metadata limit';
  END IF;
  IF p_idempotency_key IS NOT NULL AND
     (pg_catalog.length(pg_catalog.btrim(p_idempotency_key)) = 0 OR pg_catalog.length(p_idempotency_key) > 200) THEN
    RAISE EXCEPTION 'Idempotency key must contain 1 to 200 characters';
  END IF;
  v_key := COALESCE(NULLIF(pg_catalog.btrim(p_idempotency_key),''),pg_catalog.gen_random_uuid()::text);

  SELECT s.* INTO v_step
  FROM public.scientific_workflow_steps s
  JOIN public.scientific_workflow_instances i ON i.id=s.workflow_instance_id AND i.organisation_id=s.organisation_id
  WHERE s.id=p_workflow_step_id AND s.organisation_id=p_organisation_id AND i.project_id=p_project_id
  FOR UPDATE OF s;
  IF NOT FOUND THEN RAISE EXCEPTION 'Workflow step must belong to the selected project and organisation'; END IF;

  SELECT p.programme_id INTO v_project_programme_id
  FROM public.research_projects p WHERE p.id=p_project_id AND p.organisation_id=p_organisation_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Research project not found in this organisation'; END IF;
  IF v_project_programme_id IS NOT NULL AND p_programme_id IS NOT NULL
     AND v_project_programme_id IS DISTINCT FROM p_programme_id THEN
    RAISE EXCEPTION 'Selected programme does not match the research project';
  END IF;
  v_programme_id := COALESCE(p_programme_id,v_project_programme_id);
  IF v_programme_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.programmes p WHERE p.id=v_programme_id AND p.organisation_id=p_organisation_id
  ) THEN RAISE EXCEPTION 'Programme not found in this organisation'; END IF;

  SELECT * INTO v_existing FROM public.scientific_engine_jobs j
  WHERE j.organisation_id=p_organisation_id AND j.engine_key=p_engine_key AND j.idempotency_key=v_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.project_id IS DISTINCT FROM p_project_id
       OR v_existing.workflow_step_id IS DISTINCT FROM p_workflow_step_id
       OR v_existing.input_snapshot IS DISTINCT FROM COALESCE(p_input_snapshot,'{}'::jsonb)
       OR v_existing.parameters IS DISTINCT FROM COALESCE(p_parameters,'{}'::jsonb) THEN
      RAISE EXCEPTION 'Idempotency key was already used with different scientific inputs';
    END IF;
    RETURN NEXT v_existing; RETURN;
  END IF;

  IF v_step.engine_job_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.scientific_engine_jobs j
    WHERE j.id=v_step.engine_job_id AND j.organisation_id=p_organisation_id
      AND j.workflow_step_id=p_workflow_step_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Workflow step job link is inconsistent; inspect the workflow audit before retrying'; END IF;
    IF v_existing.status IN ('queued','submitted','running') THEN
      IF v_existing.engine_key IS DISTINCT FROM p_engine_key
         OR v_existing.input_snapshot IS DISTINCT FROM COALESCE(p_input_snapshot,'{}'::jsonb)
         OR v_existing.parameters IS DISTINCT FROM COALESCE(p_parameters,'{}'::jsonb) THEN
        RAISE EXCEPTION 'This workflow step already has an active scientific job with different inputs';
      END IF;
      RETURN NEXT v_existing; RETURN;
    END IF;
    IF v_step.status NOT IN ('failed','in_progress') THEN
      RAISE EXCEPTION 'A previous job is attached to this step; complete its review or explicitly reopen the step before submitting another';
    END IF;
  END IF;

  IF v_step.status='failed' THEN
    UPDATE public.scientific_workflow_steps SET status='in_progress'
    WHERE id=p_workflow_step_id AND organisation_id=p_organisation_id;
  ELSIF v_step.status NOT IN ('available','in_progress') THEN
    RAISE EXCEPTION 'Workflow step is not ready for job submission (current status: %)',v_step.status;
  END IF;

  INSERT INTO public.scientific_engine_jobs (
    organisation_id,project_id,workflow_step_id,programme_id,engine_key,status,
    input_snapshot,input_sha256,parameters,idempotency_key,created_by,submitted_at
  ) VALUES (
    p_organisation_id,p_project_id,p_workflow_step_id,v_programme_id,p_engine_key,'queued',
    COALESCE(p_input_snapshot,'{}'::jsonb),
    pg_catalog.encode(extensions.digest(pg_catalog.convert_to(COALESCE(p_input_snapshot,'{}'::jsonb)::text,'UTF8'),'sha256'),'hex'),
    COALESCE(p_parameters,'{}'::jsonb),v_key,auth.uid(),pg_catalog.clock_timestamp()
  ) RETURNING * INTO v_job;

  UPDATE public.scientific_workflow_steps SET engine_job_id=v_job.id,status='queued'
  WHERE id=p_workflow_step_id AND organisation_id=p_organisation_id RETURNING * INTO v_step;
  IF NOT FOUND THEN RAISE EXCEPTION 'Workflow step disappeared during atomic job submission'; END IF;
  RETURN NEXT v_job;
END;
$$;
REVOKE ALL ON FUNCTION private.submit_scientific_engine_job_for_workflow(uuid,uuid,uuid,uuid,text,jsonb,jsonb,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.submit_scientific_engine_job_for_workflow(uuid,uuid,uuid,uuid,text,jsonb,jsonb,text)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_scientific_engine_job_for_workflow(
  p_organisation_id uuid, p_project_id uuid, p_workflow_step_id uuid,
  p_programme_id uuid, p_engine_key text, p_input_snapshot jsonb,
  p_parameters jsonb, p_idempotency_key text
)
RETURNS SETOF public.scientific_engine_jobs
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  RETURN QUERY SELECT * FROM private.submit_scientific_engine_job_for_workflow(
    p_organisation_id,p_project_id,p_workflow_step_id,p_programme_id,
    p_engine_key,p_input_snapshot,p_parameters,p_idempotency_key
  );
END;
$$;
REVOKE ALL ON FUNCTION public.submit_scientific_engine_job_for_workflow(uuid,uuid,uuid,uuid,text,jsonb,jsonb,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_scientific_engine_job_for_workflow(uuid,uuid,uuid,uuid,text,jsonb,jsonb,text)
  TO authenticated;

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_step_update()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_allowed boolean := false;
  v_job_status text;
  v_job_failure text;
BEGIN
  IF ROW(
    NEW.organisation_id,NEW.workflow_instance_id,NEW.step_key,NEW.title,NEW.discipline,
    NEW.step_type,NEW.definition_snapshot,NEW.depends_on,NEW.required_facts,NEW.optional_when,
    NEW.prerequisite_snapshot,NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.organisation_id,OLD.workflow_instance_id,OLD.step_key,OLD.title,OLD.discipline,
    OLD.step_type,OLD.definition_snapshot,OLD.depends_on,OLD.required_facts,OLD.optional_when,
    OLD.prerequisite_snapshot,OLD.created_at
  ) THEN RAISE EXCEPTION 'Workflow step identity and definition snapshot are immutable'; END IF;

  IF auth.uid() IS NULL THEN
    IF COALESCE(auth.jwt()->>'role','') <> 'service_role' THEN
      RAISE EXCEPTION 'Unauthenticated workflow step updates are not permitted';
    END IF;
    IF NEW.engine_job_id IS NULL OR NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN
      RAISE EXCEPTION 'The worker cannot create, replace or detach a workflow job link';
    END IF;
    IF ROW(
      NEW.organisation_id,NEW.workflow_instance_id,NEW.step_key,NEW.title,NEW.discipline,
      NEW.step_type,NEW.definition_snapshot,NEW.depends_on,NEW.required_facts,NEW.optional_when,
      NEW.prerequisite_snapshot,NEW.input_refs,NEW.engine_job_id,NEW.waiver_rationale,
      NEW.completed_by,NEW.completed_at,NEW.created_at,NEW.blocked_reasons
    ) IS DISTINCT FROM ROW(
      OLD.organisation_id,OLD.workflow_instance_id,OLD.step_key,OLD.title,OLD.discipline,
      OLD.step_type,OLD.definition_snapshot,OLD.depends_on,OLD.required_facts,OLD.optional_when,
      OLD.prerequisite_snapshot,OLD.input_refs,OLD.engine_job_id,OLD.waiver_rationale,
      OLD.completed_by,OLD.completed_at,OLD.created_at,OLD.blocked_reasons
    ) THEN RAISE EXCEPTION 'Worker updates may only advance the linked job lifecycle and append outputs'; END IF;
    IF NEW.output_refs IS DISTINCT FROM OLD.output_refs AND NOT (NEW.output_refs @> OLD.output_refs) THEN
      RAISE EXCEPTION 'Worker output references must be append-only';
    END IF;

    SELECT j.status,j.failure_reason INTO v_job_status,v_job_failure
    FROM public.scientific_engine_jobs j
    WHERE j.id=NEW.engine_job_id AND j.organisation_id=NEW.organisation_id AND j.workflow_step_id=NEW.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Worker lifecycle update does not match the linked scientific job'; END IF;

    IF NEW.status='running' AND v_job_status='running' AND OLD.status IN ('queued','in_progress') THEN
      NEW.started_at := COALESCE(OLD.started_at,pg_catalog.clock_timestamp());
      NEW.failure_rationale := NULL;
    ELSIF NEW.status='review_required' AND v_job_status IN ('succeeded','review_required')
       AND OLD.status IN ('running','queued','in_progress') THEN
      NEW.failure_rationale := NULL;
    ELSIF NEW.status='failed' AND v_job_status='failed' AND OLD.status IN ('running','queued') THEN
      NEW.failure_rationale := LEFT(
        COALESCE(NULLIF(pg_catalog.btrim(v_job_failure),''),'Scientific engine job failed after exhausting its retry policy.'),2000
      );
      IF pg_catalog.length(NEW.failure_rationale)<8 THEN RAISE EXCEPTION 'Worker failure must include a documented rationale'; END IF;
    ELSE
      RAISE EXCEPTION 'Worker transition is not supported by the linked job state (% -> %, job %)',OLD.status,NEW.status,v_job_status;
    END IF;
    RETURN NEW;
  END IF;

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
    OR NEW.waiver_rationale IS DISTINCT FROM OLD.waiver_rationale OR NEW.failure_rationale IS DISTINCT FROM OLD.failure_rationale
  ) THEN RAISE EXCEPTION 'Workflow step lifecycle metadata is system-managed'; END IF;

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
      IF EXISTS (
        SELECT 1 FROM unnest(NEW.depends_on) deps(dependency)
        LEFT JOIN public.scientific_workflow_steps prerequisite ON prerequisite.organisation_id=NEW.organisation_id
          AND prerequisite.workflow_instance_id=NEW.workflow_instance_id AND prerequisite.step_key=deps.dependency
        WHERE prerequisite.id IS NULL OR prerequisite.status NOT IN ('completed','waived','not_applicable')
      ) THEN RAISE EXCEPTION 'Workflow prerequisites are not complete'; END IF;
      IF EXISTS (
        SELECT 1 FROM unnest(NEW.required_facts) reqs(required_fact)
        LEFT JOIN public.scientific_workflow_facts fact ON fact.organisation_id=NEW.organisation_id
          AND fact.workflow_instance_id=NEW.workflow_instance_id AND fact.fact_key=reqs.required_fact
        WHERE fact.id IS NULL OR fact.value IS NOT TRUE
      ) THEN RAISE EXCEPTION 'Required workflow facts have not been established as true'; END IF;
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
    IF NEW.engine_job_id IS NULL THEN RAISE EXCEPTION 'A workflow engine job link cannot be detached'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.scientific_engine_jobs j WHERE j.id=NEW.engine_job_id
      AND j.organisation_id=NEW.organisation_id AND j.workflow_step_id=NEW.id) THEN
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
REVOKE ALL ON FUNCTION private.guard_scientific_workflow_step_update() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.sync_scientific_workflow_step_from_job()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_step public.scientific_workflow_steps%ROWTYPE;
  v_artifact_refs jsonb := '[]'::jsonb;
  v_output_refs jsonb;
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
        'engine_version',NEW.engine_version,'completed_at',NEW.completed_at)
    )||v_artifact_refs;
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
REVOKE ALL ON FUNCTION private.sync_scientific_workflow_step_from_job() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS scientific_engine_jobs_sync_workflow_step ON public.scientific_engine_jobs;
CREATE TRIGGER scientific_engine_jobs_sync_workflow_step AFTER UPDATE OF status ON public.scientific_engine_jobs
  FOR EACH ROW EXECUTE FUNCTION private.sync_scientific_workflow_step_from_job();

COMMENT ON FUNCTION public.submit_scientific_engine_job_for_workflow(uuid,uuid,uuid,uuid,text,jsonb,jsonb,text) IS
  'Atomically inserts a tenant-scoped scientific job and links/queues its workflow step; duplicate submissions are idempotent.';
COMMENT ON FUNCTION private.sync_scientific_workflow_step_from_job() IS
  'Mirrors durable worker job states to the linked workflow step. Successful computations request review; they never auto-complete scientific steps.';
