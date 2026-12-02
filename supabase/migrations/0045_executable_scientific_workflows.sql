-- 0045: make the scientific workflow foundation executable and auditable.
-- Templates are immutable/versioned; project instances pin the exact definition.
-- Typed dependencies and explicit Boolean facts drive deterministic readiness.
-- Step changes and their event history are written in the same database transaction.

-- ---------------------------------------------------------------------------
-- Typed dependency columns and persisted project facts
-- ---------------------------------------------------------------------------

ALTER TABLE public.scientific_workflow_steps
  ADD COLUMN IF NOT EXISTS depends_on text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS required_facts text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS optional_when text,
  ADD COLUMN IF NOT EXISTS failure_rationale text;

UPDATE public.scientific_workflow_steps
SET depends_on = ARRAY(
      SELECT jsonb_array_elements_text(COALESCE(definition_snapshot->'dependsOn','[]'::jsonb))
    ),
    required_facts = ARRAY(
      SELECT jsonb_array_elements_text(COALESCE(definition_snapshot->'requires','[]'::jsonb))
    ),
    optional_when = definition_snapshot->>'optionalWhen';

ALTER TABLE public.scientific_workflow_steps
  ADD CONSTRAINT scientific_workflow_steps_key_format_check
  CHECK (step_key ~ '^[a-z][a-z0-9_]{1,63}$'),
  ADD CONSTRAINT scientific_workflow_steps_optional_fact_format_check
  CHECK (optional_when IS NULL OR optional_when ~ '^[a-z][a-z0-9_.-]{1,127}

CREATE TABLE public.scientific_workflow_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  workflow_instance_id uuid NOT NULL,
  fact_key text NOT NULL CHECK (fact_key ~ '^[a-z][a-z0-9_.-]{1,127}$'),
  value boolean NOT NULL,
  rationale text NOT NULL CHECK (length(trim(rationale)) BETWEEN 3 AND 2000),
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_refs) = 'array'),
  recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workflow_instance_id, fact_key),
  UNIQUE (id, organisation_id, workflow_instance_id),
  FOREIGN KEY (workflow_instance_id, organisation_id)
    REFERENCES public.scientific_workflow_instances(id, organisation_id) ON DELETE CASCADE
);
CREATE INDEX scientific_workflow_facts_instance_key_idx
  ON public.scientific_workflow_facts(organisation_id, workflow_instance_id, fact_key);
ALTER TABLE public.scientific_workflow_facts ENABLE ROW LEVEL SECURITY;
CREATE POLICY scientific_workflow_facts_member_read
  ON public.scientific_workflow_facts FOR SELECT TO authenticated
  USING (private.is_org_member(organisation_id));
CREATE POLICY scientific_workflow_facts_researcher_insert
  ON public.scientific_workflow_facts FOR INSERT TO authenticated
  WITH CHECK (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher']));
CREATE POLICY scientific_workflow_facts_researcher_update
  ON public.scientific_workflow_facts FOR UPDATE TO authenticated
  USING (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher']))
  WITH CHECK (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher']));

-- Workflow events are read-only to clients. Narrow private-schema trigger
-- functions below are the only authenticated-user path for appending history.
ALTER TABLE public.scientific_workflow_events
  DROP CONSTRAINT scientific_workflow_events_event_type_check,
  DROP CONSTRAINT scientific_workflow_events_check,
  ADD CONSTRAINT scientific_workflow_events_event_type_check CHECK (event_type IN (
    'workflow_started','step_created','step_unblocked','step_blocked',
    'step_started','step_queued','step_running','step_completed','step_failed',
    'step_waived','step_marked_not_applicable','inputs_attached','outputs_attached',
    'engine_job_linked','fact_recorded','review_requested','review_completed',
    'workflow_blocked','workflow_activated','workflow_failed','workflow_completed','workflow_cancelled'
  )),
  ADD CONSTRAINT scientific_workflow_events_check CHECK (
    workflow_step_id IS NOT NULL OR event_type IN (
      'workflow_started','workflow_blocked','workflow_activated','workflow_failed','workflow_completed','workflow_cancelled','fact_recorded'
    )
  );

-- Remove broad legacy grants and restore only the operations used by the
-- workflow application. RLS remains the row-level authorisation boundary.
REVOKE ALL PRIVILEGES ON public.scientific_workflow_templates FROM PUBLIC, anon;
GRANT SELECT ON public.scientific_workflow_templates TO authenticated;

REVOKE ALL PRIVILEGES ON public.scientific_workflow_instances FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.scientific_workflow_instances TO authenticated;
DROP POLICY IF EXISTS scientific_workflow_instances_researcher_update ON public.scientific_workflow_instances;
DROP POLICY IF EXISTS scientific_workflow_instances_admin_delete ON public.scientific_workflow_instances;

REVOKE ALL PRIVILEGES ON public.scientific_workflow_steps FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON public.scientific_workflow_steps TO authenticated;
DROP POLICY IF EXISTS scientific_workflow_steps_researcher_insert ON public.scientific_workflow_steps;
DROP POLICY IF EXISTS scientific_workflow_steps_admin_delete ON public.scientific_workflow_steps;
DROP POLICY IF EXISTS scientific_workflow_steps_researcher_update ON public.scientific_workflow_steps;
CREATE POLICY scientific_workflow_steps_authorised_update
  ON public.scientific_workflow_steps FOR UPDATE TO authenticated
  USING (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']))
  WITH CHECK (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']));

REVOKE ALL PRIVILEGES ON public.scientific_workflow_events FROM PUBLIC, anon;
GRANT SELECT ON public.scientific_workflow_events TO authenticated;

REVOKE ALL PRIVILEGES ON public.scientific_workflow_facts FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.scientific_workflow_facts TO authenticated;

-- ---------------------------------------------------------------------------
-- Definition validation and template integrity
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.scientific_workflow_definition_is_valid(p_definition jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_total integer;
  v_distinct integer;
BEGIN
  IF jsonb_typeof(p_definition) <> 'object'
     OR p_definition->>'schemaVersion' <> '1'
     OR jsonb_typeof(p_definition->'steps') <> 'array' THEN
    RETURN false;
  END IF;

  SELECT count(*), count(DISTINCT step->>'key')
    INTO v_total, v_distinct
  FROM jsonb_array_elements(p_definition->'steps') AS item(step);
  IF v_total = 0 OR v_total <> v_distinct THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_definition->'steps') AS item(step)
    WHERE COALESCE(step->>'key','') !~ '^[a-z][a-z0-9_]{1,63}$'
       OR length(trim(COALESCE(step->>'title',''))) = 0
       OR length(trim(COALESCE(step->>'discipline',''))) = 0
       OR COALESCE(step->>'stepType','') NOT IN ('research','computation','experiment','review','decision','external_analysis')
       OR (step ? 'dependsOn' AND jsonb_typeof(step->'dependsOn') <> 'array')
       OR (step ? 'requires' AND jsonb_typeof(step->'requires') <> 'array')
       OR (step ? 'optionalWhen' AND (
            jsonb_typeof(step->'optionalWhen') <> 'string'
            OR COALESCE(step->>'optionalWhen','') !~ '^[a-z][a-z0-9_.-]{1,127}
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_definition->'steps') AS item(step)
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(step->'dependsOn','[]'::jsonb)) AS dep(value)
    WHERE jsonb_typeof(dep.value) <> 'string'
       OR NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(p_definition->'steps') AS candidate(value)
         WHERE candidate.value->>'key' = dep.value #>> '{}'
       )
       OR dep.value #>> '{}' = step->>'key'
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_definition->'steps') AS item(step)
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(step->'requires','[]'::jsonb)) AS req(value)
    WHERE jsonb_typeof(req.value) <> 'string'
       OR COALESCE(req.value #>> '{}','') !~ '^[a-z][a-z0-9_.-]{1,127}$'
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    WITH RECURSIVE step_defs AS (
      SELECT value->>'key' AS step_key, value->'dependsOn' AS deps
      FROM jsonb_array_elements(p_definition->'steps')
    ),
    edges AS (
      SELECT s.step_key, dep.value AS dependency
      FROM step_defs s
      CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(s.deps,'[]'::jsonb)) AS dep(value)
    ),
    walk AS (
      SELECT e.step_key AS start_key, e.dependency AS current_key,
             ARRAY[e.step_key,e.dependency]::text[] AS path,
             e.step_key = e.dependency AS has_cycle
      FROM edges e
      UNION ALL
      SELECT w.start_key, e.dependency, w.path || e.dependency,
             e.dependency = ANY(w.path)
      FROM walk w
      JOIN edges e ON e.step_key = w.current_key
      WHERE NOT w.has_cycle
    )
    SELECT 1 FROM walk WHERE has_cycle
  ) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION private.validate_scientific_workflow_template_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.scientific_workflow_definition_is_valid(NEW.definition) THEN
    RAISE EXCEPTION 'Workflow template definition is invalid';
  END IF;
  IF NEW.definition_sha256 <> encode(
    extensions.digest(convert_to(NEW.definition::text, 'UTF8'), 'sha256'), 'hex'
  ) THEN
    RAISE EXCEPTION 'Workflow template definition checksum does not match its definition';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.scientific_workflow_definition_is_valid(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.validate_scientific_workflow_template_insert() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER scientific_workflow_templates_validate_insert
  BEFORE INSERT ON public.scientific_workflow_templates
  FOR EACH ROW EXECUTE FUNCTION private.validate_scientific_workflow_template_insert();

-- ---------------------------------------------------------------------------
-- Instance creation: exact published template snapshot -> complete step set
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_instance_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_template public.scientific_workflow_templates%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    NEW.organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to start a workflow in this organisation';
  END IF;

  IF NEW.started_by IS NOT NULL AND NEW.started_by <> auth.uid() THEN
    RAISE EXCEPTION 'Workflow starter must be the authenticated user';
  END IF;

  SELECT * INTO v_template
  FROM public.scientific_workflow_templates
  WHERE id = NEW.template_id
    AND workflow_key = NEW.template_key
    AND version = NEW.template_version
    AND status = 'published';

  IF NOT FOUND OR NEW.definition_snapshot IS DISTINCT FROM v_template.definition THEN
    RAISE EXCEPTION 'Workflow instance must pin the exact definition of a published template version';
  END IF;

  IF NOT private.scientific_workflow_definition_is_valid(NEW.definition_snapshot) THEN
    RAISE EXCEPTION 'Workflow definition snapshot is invalid';
  END IF;

  IF v_template.definition_sha256 <> encode(
    extensions.digest(convert_to(NEW.definition_snapshot::text, 'UTF8'), 'sha256'), 'hex'
  ) THEN
    RAISE EXCEPTION 'Workflow definition checksum verification failed';
  END IF;

  NEW.started_by := auth.uid();
  NEW.started_at := now();
  NEW.status := 'active';
  NEW.completed_at := NULL;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.create_scientific_workflow_steps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_step jsonb;
  v_depends text[];
  v_required text[];
  v_optional text;
  v_status text;
  v_reasons jsonb;
  v_step_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    NEW.organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN
    RAISE EXCEPTION 'Workflow creation requires an authorised organisation member';
  END IF;

  FOR v_step IN
    SELECT value FROM jsonb_array_elements(NEW.definition_snapshot->'steps') AS items(value)
  LOOP
    SELECT COALESCE(array_agg(value), ARRAY[]::text[]) INTO v_depends
    FROM jsonb_array_elements_text(COALESCE(v_step->'dependsOn','[]'::jsonb)) AS dep_items(value);

    SELECT COALESCE(array_agg(value), ARRAY[]::text[]) INTO v_required
    FROM jsonb_array_elements_text(COALESCE(v_step->'requires','[]'::jsonb)) AS dep_items(value);

    v_optional := v_step->>'optionalWhen';
    v_status := CASE
      WHEN v_optional IS NOT NULL OR cardinality(v_depends) > 0 OR cardinality(v_required) > 0 THEN 'blocked'
      ELSE 'available'
    END;

    SELECT COALESCE(jsonb_agg(reason), '[]'::jsonb) INTO v_reasons
    FROM (
      SELECT 'Complete prerequisite step: ' || dependency AS reason
      FROM unnest(v_depends) AS deps(dependency)
      UNION ALL
      SELECT 'Required input has not been established: ' || requirement AS reason
      FROM unnest(v_required) AS reqs(requirement)
      UNION ALL
      SELECT 'Applicability has not been established: ' || v_optional AS reason
      WHERE v_optional IS NOT NULL
    ) AS reasons;

    INSERT INTO public.scientific_workflow_steps (
      organisation_id, workflow_instance_id, step_key, title, discipline, step_type,
      definition_snapshot, status, prerequisite_snapshot, blocked_reasons,
      depends_on, required_facts, optional_when
    ) VALUES (
      NEW.organisation_id, NEW.id, v_step->>'key', v_step->>'title',
      v_step->>'discipline', v_step->>'stepType', v_step, v_status,
      jsonb_build_object('dependsOn',to_jsonb(v_depends),'requires',to_jsonb(v_required),'optionalWhen',v_optional),
      CASE WHEN v_status='blocked' THEN v_reasons ELSE '[]'::jsonb END,
      v_depends, v_required, v_optional
    ) RETURNING id INTO v_step_id;

    INSERT INTO public.scientific_workflow_events (
      organisation_id, workflow_instance_id, workflow_step_id, event_type, to_status,
      details, actor_id
    ) VALUES (
      NEW.organisation_id, NEW.id, v_step_id, 'step_created', v_status,
      jsonb_build_object('stepKey',v_step->>'key','stepType',v_step->>'stepType'),
      auth.uid()
    );
  END LOOP;

  INSERT INTO public.scientific_workflow_events (
    organisation_id, workflow_instance_id, event_type, to_status, details, actor_id
  ) VALUES (
    NEW.organisation_id, NEW.id, 'workflow_started', NEW.status,
    jsonb_build_object('templateKey',NEW.template_key,'templateVersion',NEW.template_version),
    auth.uid()
  );

  PERFORM private.recompute_scientific_workflow_readiness(NEW.organisation_id,NEW.id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_instance_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.create_scientific_workflow_steps() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scientific_workflow_instances_guard_insert
  BEFORE INSERT ON public.scientific_workflow_instances
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_instance_insert();
CREATE TRIGGER scientific_workflow_instances_create_steps
  AFTER INSERT ON public.scientific_workflow_instances
  FOR EACH ROW EXECUTE FUNCTION private.create_scientific_workflow_steps();

-- ---------------------------------------------------------------------------
-- Persisted fact guard and deterministic readiness recomputation
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_fact()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    NEW.organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to record workflow facts';
  END IF;
  IF TG_OP = 'UPDATE' AND (
    NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organisation_id IS DISTINCT FROM OLD.organisation_id
    OR NEW.workflow_instance_id IS DISTINCT FROM OLD.workflow_instance_id
    OR NEW.fact_key IS DISTINCT FROM OLD.fact_key
  ) THEN
    RAISE EXCEPTION 'Workflow fact identity and scope are immutable';
  END IF;
  NEW.recorded_by := auth.uid();
  NEW.recorded_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.recompute_scientific_workflow_readiness(
  p_organisation_id uuid,
  p_workflow_instance_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_step record;
  v_optional boolean;
  v_status text;
  v_reasons jsonb;
  v_all_terminal boolean;
  v_any_review boolean;
  v_any_failed boolean;
  v_all_blocked boolean;
  v_instance_status text;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    p_organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to recalculate workflow readiness';
  END IF;

  FOR v_step IN
    SELECT * FROM public.scientific_workflow_steps
    WHERE organisation_id = p_organisation_id
      AND workflow_instance_id = p_workflow_instance_id
      AND status IN ('blocked','available','not_applicable')
    ORDER BY created_at, step_key
  LOOP
    v_optional := NULL;
    IF v_step.optional_when IS NOT NULL THEN
      SELECT value INTO v_optional
      FROM public.scientific_workflow_facts
      WHERE organisation_id = p_organisation_id
        AND workflow_instance_id = p_workflow_instance_id
        AND fact_key = v_step.optional_when;
    END IF;

    IF v_step.optional_when IS NOT NULL AND v_optional IS FALSE THEN
      v_status := 'not_applicable';
      v_reasons := '[]'::jsonb;
    ELSIF v_step.optional_when IS NOT NULL AND v_optional IS DISTINCT FROM TRUE THEN
      v_status := 'blocked';
      v_reasons := jsonb_build_array(
        'Applicability has not been established: ' || v_step.optional_when || '.'
      );
    ELSE
      SELECT COALESCE(jsonb_agg(reason), '[]'::jsonb) INTO v_reasons
      FROM (
        SELECT 'Complete prerequisite step: ' || dependency AS reason
        FROM unnest(v_step.depends_on) AS deps(dependency)
        LEFT JOIN public.scientific_workflow_steps prerequisite
          ON prerequisite.organisation_id = p_organisation_id
         AND prerequisite.workflow_instance_id = p_workflow_instance_id
         AND prerequisite.step_key = deps.dependency
        WHERE prerequisite.id IS NULL
           OR prerequisite.status NOT IN ('completed','waived','not_applicable')
        UNION ALL
        SELECT CASE
          WHEN fact.value IS FALSE THEN 'Required input is confirmed absent: ' || required_fact || '.'
          ELSE 'Required input has not been established: ' || required_fact || '.'
        END AS reason
        FROM unnest(v_step.required_facts) AS reqs(required_fact)
        LEFT JOIN public.scientific_workflow_facts fact
          ON fact.organisation_id = p_organisation_id
         AND fact.workflow_instance_id = p_workflow_instance_id
         AND fact.fact_key = reqs.required_fact
        WHERE fact.id IS NULL OR fact.value IS NOT TRUE
      ) AS blocked;

      v_status := CASE WHEN jsonb_array_length(v_reasons) > 0 THEN 'blocked' ELSE 'available' END;
    END IF;

    IF v_status IS DISTINCT FROM v_step.status
       OR v_reasons IS DISTINCT FROM v_step.blocked_reasons THEN
      UPDATE public.scientific_workflow_steps
      SET status = v_status, blocked_reasons = v_reasons
      WHERE id = v_step.id AND organisation_id = p_organisation_id;
    END IF;
  END LOOP;

  SELECT
    COALESCE(bool_and(status IN ('completed','waived','not_applicable')),false),
    COALESCE(bool_or(status='review_required'),false),
    COALESCE(bool_or(status='failed'),false),
    COALESCE(bool_and(status IN ('blocked','failed','not_applicable')),false)
  INTO v_all_terminal,v_any_review,v_any_failed,v_all_blocked
  FROM public.scientific_workflow_steps
  WHERE organisation_id=p_organisation_id AND workflow_instance_id=p_workflow_instance_id;

  v_instance_status := CASE
    WHEN v_all_terminal THEN 'completed'
    WHEN v_any_review THEN 'review_required'
    WHEN v_all_blocked AND v_any_failed THEN 'failed'
    WHEN v_all_blocked THEN 'blocked'
    ELSE 'active'
  END;

  UPDATE public.scientific_workflow_instances
  SET status = v_instance_status,
      completed_at = CASE WHEN v_instance_status='completed' THEN COALESCE(completed_at,now()) ELSE NULL END
  WHERE id=p_workflow_instance_id AND organisation_id=p_organisation_id
    AND status NOT IN ('cancelled','archived')
    AND (status IS DISTINCT FROM v_instance_status
      OR (v_instance_status='completed' AND completed_at IS NULL)
      OR (v_instance_status<>'completed' AND completed_at IS NOT NULL));
END;
$$;

CREATE OR REPLACE FUNCTION private.capture_scientific_workflow_fact_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.scientific_workflow_events (
    organisation_id, workflow_instance_id, event_type, details, actor_id
  ) VALUES (
    NEW.organisation_id, NEW.workflow_instance_id, 'fact_recorded',
    jsonb_build_object(
      'factKey',NEW.fact_key,'value',NEW.value,'rationale',NEW.rationale,
      'evidenceRefs',NEW.evidence_refs,'previousValue',
      CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD.value) ELSE 'null'::jsonb END,
      'previousRationale',CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD.rationale) ELSE 'null'::jsonb END,
      'previousEvidenceRefs',CASE WHEN TG_OP='UPDATE' THEN OLD.evidence_refs ELSE '[]'::jsonb END
    ),
    auth.uid()
  );

  PERFORM private.recompute_scientific_workflow_readiness(
    NEW.organisation_id, NEW.workflow_instance_id
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_fact() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.recompute_scientific_workflow_readiness(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_scientific_workflow_fact_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scientific_workflow_facts_guard
  BEFORE INSERT OR UPDATE ON public.scientific_workflow_facts
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_fact();
CREATE TRIGGER scientific_workflow_facts_capture_event
  AFTER INSERT OR UPDATE ON public.scientific_workflow_facts
  FOR EACH ROW EXECUTE FUNCTION private.capture_scientific_workflow_fact_event();

-- ---------------------------------------------------------------------------
-- Guarded step transitions and append-only transition events
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_step_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_allowed boolean := false;
BEGIN
  IF ROW(
    NEW.organisation_id,NEW.workflow_instance_id,NEW.step_key,NEW.title,
    NEW.discipline,NEW.step_type,NEW.definition_snapshot,NEW.depends_on,
    NEW.required_facts,NEW.optional_when,NEW.prerequisite_snapshot,NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.organisation_id,OLD.workflow_instance_id,OLD.step_key,OLD.title,
    OLD.discipline,OLD.step_type,OLD.definition_snapshot,OLD.depends_on,
    OLD.required_facts,OLD.optional_when,OLD.prerequisite_snapshot,OLD.created_at
  ) THEN
    RAISE EXCEPTION 'Workflow step identity and definition snapshot are immutable';
  END IF;

  IF auth.uid() IS NULL OR NOT private.is_org_member(NEW.organisation_id) THEN
    RAISE EXCEPTION 'You are not authorised to update this workflow step';
  END IF;

  IF NEW.blocked_reasons IS DISTINCT FROM OLD.blocked_reasons AND pg_trigger_depth() <= 1 THEN
    RAISE EXCEPTION 'Workflow blocked reasons are system-managed';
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
    NEW.completed_by IS DISTINCT FROM OLD.completed_by
    OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
    OR NEW.started_at IS DISTINCT FROM OLD.started_at
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.waiver_rationale IS DISTINCT FROM OLD.waiver_rationale
    OR NEW.failure_rationale IS DISTINCT FROM OLD.failure_rationale
  ) THEN
    RAISE EXCEPTION 'Workflow step lifecycle timestamps and actors are system-managed';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- blocked/available/not_applicable are calculated states. They may only be
    -- changed by the nested readiness-recomputation trigger.
    IF pg_trigger_depth() > 1 AND NEW.status IN ('blocked','available','not_applicable') THEN
      RETURN NEW;
    END IF;
    IF NEW.status IN ('blocked','available','not_applicable') THEN
      RAISE EXCEPTION 'Workflow readiness states are calculated from dependencies and facts';
    END IF;

    CASE OLD.status
      WHEN 'available' THEN v_allowed := NEW.status IN ('in_progress','queued','waived');
      WHEN 'in_progress' THEN v_allowed := NEW.status IN ('queued','running','review_required','completed','failed','waived');
      WHEN 'queued' THEN v_allowed := NEW.status IN ('running','failed');
      WHEN 'running' THEN v_allowed := NEW.status IN ('review_required','completed','failed');
      WHEN 'review_required' THEN v_allowed := NEW.status IN ('completed','failed','in_progress');
      WHEN 'failed' THEN v_allowed := NEW.status IN ('in_progress','waived');
      WHEN 'blocked' THEN v_allowed := NEW.status = 'waived';
      ELSE v_allowed := false;
    END CASE;
    IF NOT v_allowed THEN
      RAISE EXCEPTION 'Invalid workflow step transition: % -> %', OLD.status, NEW.status;
    END IF;

    IF NEW.status = 'waived' THEN
      IF length(trim(COALESCE(NEW.waiver_rationale,''))) < 8 THEN
        RAISE EXCEPTION 'A waiver requires a documented rationale of at least 8 characters';
      END IF;
      IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator']) THEN
        RAISE EXCEPTION 'Only an organisation owner, administrator or principal investigator may waive a step';
      END IF;
    ELSE
      IF NEW.step_type='review' THEN
        IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator','reviewer']) THEN
          RAISE EXCEPTION 'Only a reviewer or programme lead may work on a review step';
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
        SELECT 1 FROM public.scientific_workflow_facts
        WHERE organisation_id=NEW.organisation_id
          AND workflow_instance_id=NEW.workflow_instance_id
          AND fact_key=NEW.optional_when AND value IS TRUE
      ) THEN
        RAISE EXCEPTION 'This optional workflow step has not been established as applicable';
      END IF;
      IF EXISTS (
        SELECT 1
        FROM unnest(NEW.depends_on) AS deps(dependency)
        LEFT JOIN public.scientific_workflow_steps prerequisite
          ON prerequisite.organisation_id=NEW.organisation_id
         AND prerequisite.workflow_instance_id=NEW.workflow_instance_id
         AND prerequisite.step_key=deps.dependency
        WHERE prerequisite.id IS NULL
           OR prerequisite.status NOT IN ('completed','waived','not_applicable')
      ) THEN
        RAISE EXCEPTION 'Workflow prerequisites are not complete';
      END IF;
      IF EXISTS (
        SELECT 1 FROM unnest(NEW.required_facts) AS reqs(required_fact)
        LEFT JOIN public.scientific_workflow_facts fact
          ON fact.organisation_id=NEW.organisation_id
         AND fact.workflow_instance_id=NEW.workflow_instance_id
         AND fact.fact_key=reqs.required_fact
        WHERE fact.id IS NULL OR fact.value IS NOT TRUE
      ) THEN
        RAISE EXCEPTION 'Required workflow facts have not been established as true';
      END IF;
    END IF;

    IF NEW.status='completed' THEN
      IF jsonb_array_length(NEW.output_refs)=0 THEN
        RAISE EXCEPTION 'A workflow step cannot be completed without at least one recorded output reference';
      END IF;
      NEW.completed_by := auth.uid();
      NEW.completed_at := now();
    ELSE
      NEW.completed_by := NULL;
      NEW.completed_at := NULL;
    END IF;

    IF NEW.status='failed' THEN
      IF length(trim(COALESCE(NEW.failure_rationale,''))) < 8 THEN
        RAISE EXCEPTION 'A failed workflow step requires a documented failure rationale of at least 8 characters';
      END IF;
    ELSE
      NEW.failure_rationale := NULL;
    END IF;

    IF NEW.status IN ('in_progress','queued','running') THEN
      NEW.started_at := COALESCE(OLD.started_at,now());
    ELSE
      NEW.started_at := OLD.started_at;
    END IF;
    IF NEW.status <> 'waived' THEN NEW.waiver_rationale := NULL; END IF;
  END IF;

  IF NEW.input_refs IS DISTINCT FROM OLD.input_refs
     OR NEW.output_refs IS DISTINCT FROM OLD.output_refs
     OR NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN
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

CREATE OR REPLACE FUNCTION private.capture_scientific_workflow_step_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_type text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_event_type := CASE NEW.status
      WHEN 'available' THEN 'step_unblocked'
      WHEN 'blocked' THEN 'step_blocked'
      WHEN 'not_applicable' THEN 'step_marked_not_applicable'
      WHEN 'in_progress' THEN 'step_started'
      WHEN 'queued' THEN 'step_queued'
      WHEN 'running' THEN 'step_running'
      WHEN 'review_required' THEN 'review_requested'
      WHEN 'completed' THEN CASE WHEN NEW.step_type='review' THEN 'review_completed' ELSE 'step_completed' END
      WHEN 'failed' THEN 'step_failed'
      WHEN 'waived' THEN 'step_waived'
      ELSE NULL
    END;

    IF v_event_type IS NOT NULL THEN
      INSERT INTO public.scientific_workflow_events (
        organisation_id,workflow_instance_id,workflow_step_id,event_type,
        from_status,to_status,details,actor_id
      ) VALUES (
        NEW.organisation_id,NEW.workflow_instance_id,NEW.id,v_event_type,
        OLD.status,NEW.status,
        jsonb_build_object(
          'stepKey',NEW.step_key,'waiverRationale',NEW.waiver_rationale,
          'failureRationale',NEW.failure_rationale,'outputRefs',NEW.output_refs
        ),
        auth.uid()
      );
    END IF;
  END IF;

  IF NEW.input_refs IS DISTINCT FROM OLD.input_refs THEN
    INSERT INTO public.scientific_workflow_events (
      organisation_id,workflow_instance_id,workflow_step_id,event_type,details,actor_id
    ) VALUES (
      NEW.organisation_id,NEW.workflow_instance_id,NEW.id,'inputs_attached',
      jsonb_build_object('stepKey',NEW.step_key,'inputRefs',NEW.input_refs),auth.uid()
    );
  END IF;

  IF NEW.output_refs IS DISTINCT FROM OLD.output_refs THEN
    INSERT INTO public.scientific_workflow_events (
      organisation_id,workflow_instance_id,workflow_step_id,event_type,details,actor_id
    ) VALUES (
      NEW.organisation_id,NEW.workflow_instance_id,NEW.id,'outputs_attached',
      jsonb_build_object('stepKey',NEW.step_key,'outputRefs',NEW.output_refs),auth.uid()
    );
  END IF;

  IF NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN
    INSERT INTO public.scientific_workflow_events (
      organisation_id,workflow_instance_id,workflow_step_id,event_type,details,actor_id
    ) VALUES (
      NEW.organisation_id,NEW.workflow_instance_id,NEW.id,'engine_job_linked',
      jsonb_build_object('stepKey',NEW.step_key,'engineJobId',NEW.engine_job_id),auth.uid()
    );
  END IF;

  IF pg_trigger_depth() = 1 AND NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM private.recompute_scientific_workflow_readiness(
      NEW.organisation_id,NEW.workflow_instance_id
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.capture_scientific_workflow_instance_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_type text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_event_type := CASE NEW.status
      WHEN 'blocked' THEN 'workflow_blocked'
      WHEN 'active' THEN CASE WHEN OLD.status='blocked' THEN 'workflow_activated' ELSE NULL END
      WHEN 'failed' THEN 'workflow_failed'
      WHEN 'completed' THEN 'workflow_completed'
      WHEN 'cancelled' THEN 'workflow_cancelled'
      ELSE NULL
    END;
    IF v_event_type IS NOT NULL THEN
      INSERT INTO public.scientific_workflow_events (
        organisation_id,workflow_instance_id,event_type,from_status,to_status,details,actor_id
      ) VALUES (
        NEW.organisation_id,NEW.id,v_event_type,OLD.status,NEW.status,
        jsonb_build_object('templateKey',NEW.template_key,'templateVersion',NEW.template_version),
        auth.uid()
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_step_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_scientific_workflow_step_event() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_scientific_workflow_instance_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scientific_workflow_steps_guard_update
  BEFORE UPDATE ON public.scientific_workflow_steps
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_step_update();
CREATE TRIGGER scientific_workflow_steps_capture_event
  AFTER UPDATE ON public.scientific_workflow_steps
  FOR EACH ROW EXECUTE FUNCTION private.capture_scientific_workflow_step_event();
CREATE TRIGGER scientific_workflow_instances_capture_event
  AFTER UPDATE ON public.scientific_workflow_instances
  FOR EACH ROW EXECUTE FUNCTION private.capture_scientific_workflow_instance_event();

-- ---------------------------------------------------------------------------
-- Publish the first complete set of reusable research workflow templates.
-- Templates are scaffolds: they express prerequisites and evidence gates, not
-- automatic scientific conclusions or a claim that an engine has executed.
-- ---------------------------------------------------------------------------

WITH templates(workflow_key,discipline,title,objective,description,definition) AS (
  VALUES
  (
    'biological_target_assessment','biological_intelligence',
    'Biological target assessment',
    'Assess a disease-relevant biological target using traceable organism, sequence, structure and target evidence.',
    'A reusable pathway for framing a target hypothesis, validating its biological context and documenting evidence limitations.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"frame_research_question","title":"Frame the research question","discipline":"biological_intelligence","stepType":"research","requires":["research_question.approved"]},
        {"key":"establish_organism_context","title":"Establish organism and disease context","discipline":"biological_intelligence","stepType":"research","dependsOn":["frame_research_question"],"requires":["organism.identified","disease_context.documented"]},
        {"key":"register_target_hypothesis","title":"Register the target hypothesis","discipline":"biological_intelligence","stepType":"research","dependsOn":["establish_organism_context"],"requires":["target.hypothesis_registered"]},
        {"key":"validate_target_sequence","title":"Validate target sequence and provenance","discipline":"biological_intelligence","stepType":"computation","dependsOn":["register_target_hypothesis"],"requires":["sequence.available","sequence.source_verified","sequence.validated"]},
        {"key":"assess_target_structure","title":"Assess target structure","discipline":"structural_bioinformatics","stepType":"computation","dependsOn":["validate_target_sequence"],"optionalWhen":"structure.analysis_requested","requires":["structure.available","structure.source_verified"]},
        {"key":"review_target_evidence","title":"Review target evidence and uncertainty","discipline":"biological_intelligence","stepType":"review","dependsOn":["validate_target_sequence","assess_target_structure"],"requires":["target.evidence_reviewed","target.limitations_recorded"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'vaccine_antigen_immunoinformatics','vaccine_research',
    'Vaccine antigen and immunoinformatics assessment',
    'Assess an antigen hypothesis through sequence validation, epitope prediction, population context and scientific review.',
    'A vaccine research pathway that keeps computational predictions distinct from experimentally demonstrated immunogenicity.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"define_vaccine_research_scope","title":"Define pathogen and vaccine research scope","discipline":"vaccine_research","stepType":"research","requires":["research_question.approved","pathogen.context_defined"]},
        {"key":"register_antigen_hypothesis","title":"Register antigen hypothesis","discipline":"vaccine_research","stepType":"research","dependsOn":["define_vaccine_research_scope"],"requires":["antigen.hypothesis_registered"]},
        {"key":"validate_antigen_sequence","title":"Validate antigen sequence and provenance","discipline":"biological_intelligence","stepType":"computation","dependsOn":["register_antigen_hypothesis"],"requires":["antigen.sequence_available","sequence.validated","sequence.source_verified"]},
        {"key":"run_mhc_predictions","title":"Run MHC binding predictions","discipline":"immunoinformatics","stepType":"computation","dependsOn":["validate_antigen_sequence"],"requires":["hla.alleles_selected","prediction.method_selected"]},
        {"key":"review_epitope_evidence","title":"Review epitope evidence and liabilities","discipline":"immunoinformatics","stepType":"review","dependsOn":["run_mhc_predictions"],"requires":["epitopes.reviewed","prediction.limitations_recorded"]},
        {"key":"estimate_population_coverage","title":"Estimate population coverage","discipline":"immunoinformatics","stepType":"computation","dependsOn":["review_epitope_evidence"],"optionalWhen":"population.coverage_requested","requires":["population.hla_frequency_dataset_available"]},
        {"key":"review_antigen_construct","title":"Review antigen construct and experimental follow-up","discipline":"vaccine_research","stepType":"decision","dependsOn":["review_epitope_evidence","estimate_population_coverage"],"requires":["construct.design_reviewed","experimental.follow_up_defined"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'therapeutic_molecular_discovery','therapeutic_discovery',
    'Therapeutic and molecular discovery',
    'Connect a target hypothesis to chemical identity, molecular analysis, optional structure-based modelling and candidate review.',
    'A small-molecule pathway with explicit chemical, structural and computational evidence gates.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"establish_target_mechanism","title":"Establish target and mechanism hypothesis","discipline":"therapeutic_discovery","stepType":"research","requires":["target.hypothesis_registered","target.mechanism_evidence_reviewed"]},
        {"key":"register_compound_set","title":"Register and qualify compound set","discipline":"cheminformatics","stepType":"research","dependsOn":["establish_target_mechanism"],"requires":["compound_set.registered","compound.identities_validated"]},
        {"key":"analyse_chemical_properties","title":"Analyse chemical identity and properties","discipline":"cheminformatics","stepType":"computation","dependsOn":["register_compound_set"],"requires":["chemical.standardisation_reviewed","chemical.descriptors_available"]},
        {"key":"prepare_target_structure","title":"Prepare target structure","discipline":"structural_bioinformatics","stepType":"computation","dependsOn":["establish_target_mechanism"],"optionalWhen":"structure.preparation_requested","requires":["target.structure_available","receptor.prepared"]},
        {"key":"perform_molecular_modelling","title":"Perform molecular modelling","discipline":"molecular_modelling","stepType":"computation","dependsOn":["analyse_chemical_properties","prepare_target_structure"],"optionalWhen":"molecular_modelling.requested","requires":["ligand.prepared","modelling.parameters_reviewed"]},
        {"key":"review_candidate_evidence","title":"Review candidate evidence and liabilities","discipline":"therapeutic_discovery","stepType":"decision","dependsOn":["analyse_chemical_properties","prepare_target_structure","perform_molecular_modelling"],"requires":["candidate.evidence_reviewed","candidate.liabilities_recorded","candidate.next_experiment_defined"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'diagnostic_assay_development','diagnostic_research',
    'Diagnostic assay development',
    'Define intended use, biomarker rationale, reference method, analytical validation plan and evidence review.',
    'A diagnostic development pathway that distinguishes analytical performance from clinical validity and clinical utility.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"define_intended_use","title":"Define intended use and population","discipline":"diagnostic_research","stepType":"research","requires":["diagnostic.intended_use_defined","population.defined","sample_type.defined"]},
        {"key":"assess_biomarker_evidence","title":"Assess biomarker rationale and evidence","discipline":"diagnostic_research","stepType":"research","dependsOn":["define_intended_use"],"requires":["biomarker.hypothesis_registered","biomarker.evidence_reviewed"]},
        {"key":"define_reference_method","title":"Define reference method","discipline":"diagnostic_research","stepType":"research","dependsOn":["assess_biomarker_evidence"],"requires":["reference_method.defined"]},
        {"key":"approve_analytical_validation_plan","title":"Approve analytical validation plan","discipline":"diagnostic_research","stepType":"review","dependsOn":["define_reference_method"],"requires":["analytical.validation_plan_approved","acceptance.criteria_defined"]},
        {"key":"execute_pilot_assay","title":"Execute pilot assay and capture raw data","discipline":"experimental_research","stepType":"experiment","dependsOn":["approve_analytical_validation_plan"],"requires":["assay.protocol_versioned","assay.controls_defined","assay.replicates_defined","assay.data_available"]},
        {"key":"review_analytical_performance","title":"Review analytical performance and limitations","discipline":"diagnostic_research","stepType":"review","dependsOn":["execute_pilot_assay"],"requires":["assay.qc_reviewed","analytical.performance_estimated","limitations.recorded"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'experimental_validation','experimental_research',
    'Experimental validation',
    'Plan, execute and review an experiment with versioned protocols, controls, replicates, raw observations and limitations.',
    'A reusable experimental pathway that preserves negative findings, deviations and independent review.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"define_hypothesis_endpoints","title":"Define hypothesis and measurable endpoints","discipline":"experimental_research","stepType":"research","requires":["hypothesis.registered","endpoints.defined"]},
        {"key":"version_experimental_protocol","title":"Version protocol, controls and replicates","discipline":"experimental_research","stepType":"research","dependsOn":["define_hypothesis_endpoints"],"requires":["protocol.versioned","controls.defined","replicates.defined","acceptance.criteria_defined"]},
        {"key":"qualify_samples_and_materials","title":"Qualify samples and materials","discipline":"experimental_research","stepType":"research","dependsOn":["version_experimental_protocol"],"requires":["samples.qualified","materials.qualified"]},
        {"key":"execute_experiment","title":"Execute experiment and capture raw observations","discipline":"experimental_research","stepType":"experiment","dependsOn":["qualify_samples_and_materials"],"requires":["experiment.performed","raw_data.captured","deviations.recorded"]},
        {"key":"perform_quality_review","title":"Perform data quality review","discipline":"experimental_research","stepType":"review","dependsOn":["execute_experiment"],"requires":["qc.reviewed","replicate.integrity_reviewed"]},
        {"key":"analyse_and_interpret_results","title":"Analyse results and record limitations","discipline":"experimental_research","stepType":"computation","dependsOn":["perform_quality_review"],"requires":["analysis.completed","limitations.recorded"]},
        {"key":"independent_experimental_review","title":"Complete independent scientific review","discipline":"experimental_research","stepType":"review","dependsOn":["analyse_and_interpret_results"],"requires":["reviewer.assigned","independent.review_completed"]}
      ]
    }
    $json$::jsonb
  )
)
INSERT INTO public.scientific_workflow_templates (
  workflow_key,version,discipline,title,objective,description,definition,
  definition_sha256,status,published_at
)
SELECT
  workflow_key,1,discipline,title,objective,description,definition,
  encode(extensions.digest(convert_to(definition::text,'UTF8'),'sha256'),'hex'),
  'published',now()
FROM templates
ON CONFLICT (workflow_key,version) DO NOTHING;

COMMENT ON TABLE public.scientific_workflow_facts IS
  'Explicit, organisation-scoped Boolean facts that satisfy or block workflow prerequisites. Unknown facts are absent; false is an explicit negative finding.';
COMMENT ON COLUMN public.scientific_workflow_steps.depends_on IS
  'Typed prerequisite step keys. A dependency is satisfied only by completed, waived or not_applicable status.';
COMMENT ON COLUMN public.scientific_workflow_steps.required_facts IS
  'Typed Boolean fact keys that must be explicitly true before a step can start.';
COMMENT ON COLUMN public.scientific_workflow_steps.optional_when IS
  'Optional branch applicability fact. True activates the step; false marks it not_applicable; unknown blocks it.';
),
  ADD CONSTRAINT scientific_workflow_steps_failure_rationale_check
  CHECK (status <> 'failed' OR length(trim(COALESCE(failure_rationale,''))) >= 8);
),
  ADD CONSTRAINT scientific_workflow_steps_failure_rationale_check
  CHECK (status <> 'failed' OR length(trim(COALESCE(failure_rationale,''))) >= 8);

CREATE TABLE public.scientific_workflow_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  workflow_instance_id uuid NOT NULL,
  fact_key text NOT NULL CHECK (fact_key ~ '^[a-z][a-z0-9_.-]{1,127}$'),
  value boolean NOT NULL,
  rationale text NOT NULL CHECK (length(trim(rationale)) BETWEEN 3 AND 2000),
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_refs) = 'array'),
  recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workflow_instance_id, fact_key),
  UNIQUE (id, organisation_id, workflow_instance_id),
  FOREIGN KEY (workflow_instance_id, organisation_id)
    REFERENCES public.scientific_workflow_instances(id, organisation_id) ON DELETE CASCADE
);
CREATE INDEX scientific_workflow_facts_instance_key_idx
  ON public.scientific_workflow_facts(organisation_id, workflow_instance_id, fact_key);
ALTER TABLE public.scientific_workflow_facts ENABLE ROW LEVEL SECURITY;
CREATE POLICY scientific_workflow_facts_member_read
  ON public.scientific_workflow_facts FOR SELECT TO authenticated
  USING (private.is_org_member(organisation_id));
CREATE POLICY scientific_workflow_facts_researcher_insert
  ON public.scientific_workflow_facts FOR INSERT TO authenticated
  WITH CHECK (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher']));
CREATE POLICY scientific_workflow_facts_researcher_update
  ON public.scientific_workflow_facts FOR UPDATE TO authenticated
  USING (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher']))
  WITH CHECK (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher']));

-- Workflow events are read-only to clients. Narrow private-schema trigger
-- functions below are the only authenticated-user path for appending history.
ALTER TABLE public.scientific_workflow_events
  DROP CONSTRAINT scientific_workflow_events_event_type_check,
  DROP CONSTRAINT scientific_workflow_events_check,
  ADD CONSTRAINT scientific_workflow_events_event_type_check CHECK (event_type IN (
    'workflow_started','step_created','step_unblocked','step_blocked',
    'step_started','step_queued','step_running','step_completed','step_failed',
    'step_waived','step_marked_not_applicable','inputs_attached','outputs_attached',
    'engine_job_linked','fact_recorded','review_requested','review_completed',
    'workflow_blocked','workflow_activated','workflow_failed','workflow_completed','workflow_cancelled'
  )),
  ADD CONSTRAINT scientific_workflow_events_check CHECK (
    workflow_step_id IS NOT NULL OR event_type IN (
      'workflow_started','workflow_blocked','workflow_activated','workflow_failed','workflow_completed','workflow_cancelled','fact_recorded'
    )
  );

-- Remove broad legacy grants and restore only the operations used by the
-- workflow application. RLS remains the row-level authorisation boundary.
REVOKE ALL PRIVILEGES ON public.scientific_workflow_templates FROM PUBLIC, anon;
GRANT SELECT ON public.scientific_workflow_templates TO authenticated;

REVOKE ALL PRIVILEGES ON public.scientific_workflow_instances FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.scientific_workflow_instances TO authenticated;
DROP POLICY IF EXISTS scientific_workflow_instances_researcher_update ON public.scientific_workflow_instances;
DROP POLICY IF EXISTS scientific_workflow_instances_admin_delete ON public.scientific_workflow_instances;

REVOKE ALL PRIVILEGES ON public.scientific_workflow_steps FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON public.scientific_workflow_steps TO authenticated;
DROP POLICY IF EXISTS scientific_workflow_steps_researcher_insert ON public.scientific_workflow_steps;
DROP POLICY IF EXISTS scientific_workflow_steps_admin_delete ON public.scientific_workflow_steps;
DROP POLICY IF EXISTS scientific_workflow_steps_researcher_update ON public.scientific_workflow_steps;
CREATE POLICY scientific_workflow_steps_authorised_update
  ON public.scientific_workflow_steps FOR UPDATE TO authenticated
  USING (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']))
  WITH CHECK (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']));

REVOKE ALL PRIVILEGES ON public.scientific_workflow_events FROM PUBLIC, anon;
GRANT SELECT ON public.scientific_workflow_events TO authenticated;

REVOKE ALL PRIVILEGES ON public.scientific_workflow_facts FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.scientific_workflow_facts TO authenticated;

-- ---------------------------------------------------------------------------
-- Definition validation and template integrity
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.scientific_workflow_definition_is_valid(p_definition jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_total integer;
  v_distinct integer;
BEGIN
  IF jsonb_typeof(p_definition) <> 'object'
     OR p_definition->>'schemaVersion' <> '1'
     OR jsonb_typeof(p_definition->'steps') <> 'array' THEN
    RETURN false;
  END IF;

  SELECT count(*), count(DISTINCT step->>'key')
    INTO v_total, v_distinct
  FROM jsonb_array_elements(p_definition->'steps') AS item(step);
  IF v_total = 0 OR v_total <> v_distinct THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_definition->'steps') AS item(step)
    WHERE COALESCE(step->>'key','') !~ '^[a-z][a-z0-9_]{1,63}$'
       OR length(trim(COALESCE(step->>'title',''))) = 0
       OR length(trim(COALESCE(step->>'discipline',''))) = 0
       OR COALESCE(step->>'stepType','') NOT IN ('research','computation','experiment','review','decision','external_analysis')
       OR (step ? 'dependsOn' AND jsonb_typeof(step->'dependsOn') <> 'array')
       OR (step ? 'requires' AND jsonb_typeof(step->'requires') <> 'array')
       OR (step ? 'optionalWhen' AND jsonb_typeof(step->'optionalWhen') <> 'string')
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_definition->'steps') AS item(step)
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(step->'dependsOn','[]'::jsonb)) AS dep(value)
    WHERE jsonb_typeof(dep.value) <> 'string'
       OR NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(p_definition->'steps') AS candidate(value)
         WHERE candidate.value->>'key' = dep.value #>> '{}'
       )
       OR dep.value #>> '{}' = step->>'key'
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_definition->'steps') AS item(step)
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(step->'requires','[]'::jsonb)) AS req(value)
    WHERE jsonb_typeof(req.value) <> 'string'
       OR COALESCE(req.value #>> '{}','') !~ '^[a-z][a-z0-9_.-]{1,127}$'
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    WITH RECURSIVE step_defs AS (
      SELECT value->>'key' AS step_key, value->'dependsOn' AS deps
      FROM jsonb_array_elements(p_definition->'steps')
    ),
    edges AS (
      SELECT s.step_key, dep.value AS dependency
      FROM step_defs s
      CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(s.deps,'[]'::jsonb)) AS dep(value)
    ),
    walk AS (
      SELECT e.step_key AS start_key, e.dependency AS current_key,
             ARRAY[e.step_key,e.dependency]::text[] AS path,
             e.step_key = e.dependency AS has_cycle
      FROM edges e
      UNION ALL
      SELECT w.start_key, e.dependency, w.path || e.dependency,
             e.dependency = ANY(w.path)
      FROM walk w
      JOIN edges e ON e.step_key = w.current_key
      WHERE NOT w.has_cycle
    )
    SELECT 1 FROM walk WHERE has_cycle
  ) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION private.validate_scientific_workflow_template_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.scientific_workflow_definition_is_valid(NEW.definition) THEN
    RAISE EXCEPTION 'Workflow template definition is invalid';
  END IF;
  IF NEW.definition_sha256 <> encode(
    extensions.digest(convert_to(NEW.definition::text, 'UTF8'), 'sha256'), 'hex'
  ) THEN
    RAISE EXCEPTION 'Workflow template definition checksum does not match its definition';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.scientific_workflow_definition_is_valid(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.validate_scientific_workflow_template_insert() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER scientific_workflow_templates_validate_insert
  BEFORE INSERT ON public.scientific_workflow_templates
  FOR EACH ROW EXECUTE FUNCTION private.validate_scientific_workflow_template_insert();

-- ---------------------------------------------------------------------------
-- Instance creation: exact published template snapshot -> complete step set
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_instance_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_template public.scientific_workflow_templates%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    NEW.organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to start a workflow in this organisation';
  END IF;

  IF NEW.started_by IS NOT NULL AND NEW.started_by <> auth.uid() THEN
    RAISE EXCEPTION 'Workflow starter must be the authenticated user';
  END IF;

  SELECT * INTO v_template
  FROM public.scientific_workflow_templates
  WHERE id = NEW.template_id
    AND workflow_key = NEW.template_key
    AND version = NEW.template_version
    AND status = 'published';

  IF NOT FOUND OR NEW.definition_snapshot IS DISTINCT FROM v_template.definition THEN
    RAISE EXCEPTION 'Workflow instance must pin the exact definition of a published template version';
  END IF;

  IF NOT private.scientific_workflow_definition_is_valid(NEW.definition_snapshot) THEN
    RAISE EXCEPTION 'Workflow definition snapshot is invalid';
  END IF;

  IF v_template.definition_sha256 <> encode(
    extensions.digest(convert_to(NEW.definition_snapshot::text, 'UTF8'), 'sha256'), 'hex'
  ) THEN
    RAISE EXCEPTION 'Workflow definition checksum verification failed';
  END IF;

  NEW.started_by := auth.uid();
  NEW.started_at := now();
  NEW.status := 'active';
  NEW.completed_at := NULL;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.create_scientific_workflow_steps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_step jsonb;
  v_depends text[];
  v_required text[];
  v_optional text;
  v_status text;
  v_reasons jsonb;
  v_step_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    NEW.organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN
    RAISE EXCEPTION 'Workflow creation requires an authorised organisation member';
  END IF;

  FOR v_step IN
    SELECT value FROM jsonb_array_elements(NEW.definition_snapshot->'steps') AS items(value)
  LOOP
    SELECT COALESCE(array_agg(value), ARRAY[]::text[]) INTO v_depends
    FROM jsonb_array_elements_text(COALESCE(v_step->'dependsOn','[]'::jsonb)) AS dep_items(value);

    SELECT COALESCE(array_agg(value), ARRAY[]::text[]) INTO v_required
    FROM jsonb_array_elements_text(COALESCE(v_step->'requires','[]'::jsonb)) AS dep_items(value);

    v_optional := v_step->>'optionalWhen';
    v_status := CASE
      WHEN v_optional IS NOT NULL OR cardinality(v_depends) > 0 OR cardinality(v_required) > 0 THEN 'blocked'
      ELSE 'available'
    END;

    SELECT COALESCE(jsonb_agg(reason), '[]'::jsonb) INTO v_reasons
    FROM (
      SELECT 'Complete prerequisite step: ' || dependency AS reason
      FROM unnest(v_depends) AS deps(dependency)
      UNION ALL
      SELECT 'Required input has not been established: ' || requirement AS reason
      FROM unnest(v_required) AS reqs(requirement)
      UNION ALL
      SELECT 'Applicability has not been established: ' || v_optional AS reason
      WHERE v_optional IS NOT NULL
    ) AS reasons;

    INSERT INTO public.scientific_workflow_steps (
      organisation_id, workflow_instance_id, step_key, title, discipline, step_type,
      definition_snapshot, status, prerequisite_snapshot, blocked_reasons,
      depends_on, required_facts, optional_when
    ) VALUES (
      NEW.organisation_id, NEW.id, v_step->>'key', v_step->>'title',
      v_step->>'discipline', v_step->>'stepType', v_step, v_status,
      jsonb_build_object('dependsOn',to_jsonb(v_depends),'requires',to_jsonb(v_required),'optionalWhen',v_optional),
      CASE WHEN v_status='blocked' THEN v_reasons ELSE '[]'::jsonb END,
      v_depends, v_required, v_optional
    ) RETURNING id INTO v_step_id;

    INSERT INTO public.scientific_workflow_events (
      organisation_id, workflow_instance_id, workflow_step_id, event_type, to_status,
      details, actor_id
    ) VALUES (
      NEW.organisation_id, NEW.id, v_step_id, 'step_created', v_status,
      jsonb_build_object('stepKey',v_step->>'key','stepType',v_step->>'stepType'),
      auth.uid()
    );
  END LOOP;

  INSERT INTO public.scientific_workflow_events (
    organisation_id, workflow_instance_id, event_type, to_status, details, actor_id
  ) VALUES (
    NEW.organisation_id, NEW.id, 'workflow_started', NEW.status,
    jsonb_build_object('templateKey',NEW.template_key,'templateVersion',NEW.template_version),
    auth.uid()
  );

  PERFORM private.recompute_scientific_workflow_readiness(NEW.organisation_id,NEW.id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_instance_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.create_scientific_workflow_steps() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scientific_workflow_instances_guard_insert
  BEFORE INSERT ON public.scientific_workflow_instances
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_instance_insert();
CREATE TRIGGER scientific_workflow_instances_create_steps
  AFTER INSERT ON public.scientific_workflow_instances
  FOR EACH ROW EXECUTE FUNCTION private.create_scientific_workflow_steps();

-- ---------------------------------------------------------------------------
-- Persisted fact guard and deterministic readiness recomputation
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_fact()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    NEW.organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to record workflow facts';
  END IF;
  IF TG_OP = 'UPDATE' AND (
    NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organisation_id IS DISTINCT FROM OLD.organisation_id
    OR NEW.workflow_instance_id IS DISTINCT FROM OLD.workflow_instance_id
    OR NEW.fact_key IS DISTINCT FROM OLD.fact_key
  ) THEN
    RAISE EXCEPTION 'Workflow fact identity and scope are immutable';
  END IF;
  NEW.recorded_by := auth.uid();
  NEW.recorded_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.recompute_scientific_workflow_readiness(
  p_organisation_id uuid,
  p_workflow_instance_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_step record;
  v_optional boolean;
  v_status text;
  v_reasons jsonb;
  v_all_terminal boolean;
  v_any_review boolean;
  v_any_failed boolean;
  v_all_blocked boolean;
  v_instance_status text;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    p_organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to recalculate workflow readiness';
  END IF;

  FOR v_step IN
    SELECT * FROM public.scientific_workflow_steps
    WHERE organisation_id = p_organisation_id
      AND workflow_instance_id = p_workflow_instance_id
      AND status IN ('blocked','available','not_applicable')
    ORDER BY created_at, step_key
  LOOP
    v_optional := NULL;
    IF v_step.optional_when IS NOT NULL THEN
      SELECT value INTO v_optional
      FROM public.scientific_workflow_facts
      WHERE organisation_id = p_organisation_id
        AND workflow_instance_id = p_workflow_instance_id
        AND fact_key = v_step.optional_when;
    END IF;

    IF v_step.optional_when IS NOT NULL AND v_optional IS FALSE THEN
      v_status := 'not_applicable';
      v_reasons := '[]'::jsonb;
    ELSIF v_step.optional_when IS NOT NULL AND v_optional IS DISTINCT FROM TRUE THEN
      v_status := 'blocked';
      v_reasons := jsonb_build_array(
        'Applicability has not been established: ' || v_step.optional_when || '.'
      );
    ELSE
      SELECT COALESCE(jsonb_agg(reason), '[]'::jsonb) INTO v_reasons
      FROM (
        SELECT 'Complete prerequisite step: ' || dependency AS reason
        FROM unnest(v_step.depends_on) AS deps(dependency)
        LEFT JOIN public.scientific_workflow_steps prerequisite
          ON prerequisite.organisation_id = p_organisation_id
         AND prerequisite.workflow_instance_id = p_workflow_instance_id
         AND prerequisite.step_key = deps.dependency
        WHERE prerequisite.id IS NULL
           OR prerequisite.status NOT IN ('completed','waived','not_applicable')
        UNION ALL
        SELECT CASE
          WHEN fact.value IS FALSE THEN 'Required input is confirmed absent: ' || required_fact || '.'
          ELSE 'Required input has not been established: ' || required_fact || '.'
        END AS reason
        FROM unnest(v_step.required_facts) AS reqs(required_fact)
        LEFT JOIN public.scientific_workflow_facts fact
          ON fact.organisation_id = p_organisation_id
         AND fact.workflow_instance_id = p_workflow_instance_id
         AND fact.fact_key = reqs.required_fact
        WHERE fact.id IS NULL OR fact.value IS NOT TRUE
      ) AS blocked;

      v_status := CASE WHEN jsonb_array_length(v_reasons) > 0 THEN 'blocked' ELSE 'available' END;
    END IF;

    IF v_status IS DISTINCT FROM v_step.status
       OR v_reasons IS DISTINCT FROM v_step.blocked_reasons THEN
      UPDATE public.scientific_workflow_steps
      SET status = v_status, blocked_reasons = v_reasons
      WHERE id = v_step.id AND organisation_id = p_organisation_id;
    END IF;
  END LOOP;

  SELECT
    COALESCE(bool_and(status IN ('completed','waived','not_applicable')),false),
    COALESCE(bool_or(status='review_required'),false),
    COALESCE(bool_or(status='failed'),false),
    COALESCE(bool_and(status IN ('blocked','failed','not_applicable')),false)
  INTO v_all_terminal,v_any_review,v_any_failed,v_all_blocked
  FROM public.scientific_workflow_steps
  WHERE organisation_id=p_organisation_id AND workflow_instance_id=p_workflow_instance_id;

  v_instance_status := CASE
    WHEN v_all_terminal THEN 'completed'
    WHEN v_any_review THEN 'review_required'
    WHEN v_all_blocked AND v_any_failed THEN 'failed'
    WHEN v_all_blocked THEN 'blocked'
    ELSE 'active'
  END;

  UPDATE public.scientific_workflow_instances
  SET status = v_instance_status,
      completed_at = CASE WHEN v_instance_status='completed' THEN COALESCE(completed_at,now()) ELSE NULL END
  WHERE id=p_workflow_instance_id AND organisation_id=p_organisation_id
    AND status NOT IN ('cancelled','archived')
    AND (status IS DISTINCT FROM v_instance_status
      OR (v_instance_status='completed' AND completed_at IS NULL)
      OR (v_instance_status<>'completed' AND completed_at IS NOT NULL));
END;
$$;

CREATE OR REPLACE FUNCTION private.capture_scientific_workflow_fact_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.scientific_workflow_events (
    organisation_id, workflow_instance_id, event_type, details, actor_id
  ) VALUES (
    NEW.organisation_id, NEW.workflow_instance_id, 'fact_recorded',
    jsonb_build_object(
      'factKey',NEW.fact_key,'value',NEW.value,'rationale',NEW.rationale,
      'evidenceRefs',NEW.evidence_refs,'previousValue',
      CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD.value) ELSE 'null'::jsonb END,
      'previousRationale',CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD.rationale) ELSE 'null'::jsonb END,
      'previousEvidenceRefs',CASE WHEN TG_OP='UPDATE' THEN OLD.evidence_refs ELSE '[]'::jsonb END
    ),
    auth.uid()
  );

  PERFORM private.recompute_scientific_workflow_readiness(
    NEW.organisation_id, NEW.workflow_instance_id
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_fact() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.recompute_scientific_workflow_readiness(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_scientific_workflow_fact_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scientific_workflow_facts_guard
  BEFORE INSERT OR UPDATE ON public.scientific_workflow_facts
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_fact();
CREATE TRIGGER scientific_workflow_facts_capture_event
  AFTER INSERT OR UPDATE ON public.scientific_workflow_facts
  FOR EACH ROW EXECUTE FUNCTION private.capture_scientific_workflow_fact_event();

-- ---------------------------------------------------------------------------
-- Guarded step transitions and append-only transition events
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_step_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_allowed boolean := false;
BEGIN
  IF ROW(
    NEW.organisation_id,NEW.workflow_instance_id,NEW.step_key,NEW.title,
    NEW.discipline,NEW.step_type,NEW.definition_snapshot,NEW.depends_on,
    NEW.required_facts,NEW.optional_when,NEW.prerequisite_snapshot,NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.organisation_id,OLD.workflow_instance_id,OLD.step_key,OLD.title,
    OLD.discipline,OLD.step_type,OLD.definition_snapshot,OLD.depends_on,
    OLD.required_facts,OLD.optional_when,OLD.prerequisite_snapshot,OLD.created_at
  ) THEN
    RAISE EXCEPTION 'Workflow step identity and definition snapshot are immutable';
  END IF;

  IF auth.uid() IS NULL OR NOT private.is_org_member(NEW.organisation_id) THEN
    RAISE EXCEPTION 'You are not authorised to update this workflow step';
  END IF;

  IF NEW.blocked_reasons IS DISTINCT FROM OLD.blocked_reasons AND pg_trigger_depth() <= 1 THEN
    RAISE EXCEPTION 'Workflow blocked reasons are system-managed';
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
    NEW.completed_by IS DISTINCT FROM OLD.completed_by
    OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
    OR NEW.started_at IS DISTINCT FROM OLD.started_at
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  ) THEN
    RAISE EXCEPTION 'Workflow step lifecycle timestamps and actors are system-managed';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- blocked/available/not_applicable are calculated states. They may only be
    -- changed by the nested readiness-recomputation trigger.
    IF pg_trigger_depth() > 1 AND NEW.status IN ('blocked','available','not_applicable') THEN
      RETURN NEW;
    END IF;
    IF NEW.status IN ('blocked','available','not_applicable') THEN
      RAISE EXCEPTION 'Workflow readiness states are calculated from dependencies and facts';
    END IF;

    CASE OLD.status
      WHEN 'available' THEN v_allowed := NEW.status IN ('in_progress','queued','waived');
      WHEN 'in_progress' THEN v_allowed := NEW.status IN ('queued','running','review_required','completed','failed','waived');
      WHEN 'queued' THEN v_allowed := NEW.status IN ('running','failed');
      WHEN 'running' THEN v_allowed := NEW.status IN ('review_required','completed','failed');
      WHEN 'review_required' THEN v_allowed := NEW.status IN ('completed','failed','in_progress');
      WHEN 'failed' THEN v_allowed := NEW.status IN ('in_progress','waived');
      WHEN 'blocked' THEN v_allowed := NEW.status = 'waived';
      ELSE v_allowed := false;
    END CASE;
    IF NOT v_allowed THEN
      RAISE EXCEPTION 'Invalid workflow step transition: % -> %', OLD.status, NEW.status;
    END IF;

    IF NEW.status = 'waived' THEN
      IF length(trim(COALESCE(NEW.waiver_rationale,''))) < 8 THEN
        RAISE EXCEPTION 'A waiver requires a documented rationale of at least 8 characters';
      END IF;
      IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator']) THEN
        RAISE EXCEPTION 'Only an organisation owner, administrator or principal investigator may waive a step';
      END IF;
    ELSE
      IF NEW.step_type='review' THEN
        IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator','reviewer']) THEN
          RAISE EXCEPTION 'Only a reviewer or programme lead may work on a review step';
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
        SELECT 1 FROM public.scientific_workflow_facts
        WHERE organisation_id=NEW.organisation_id
          AND workflow_instance_id=NEW.workflow_instance_id
          AND fact_key=NEW.optional_when AND value IS TRUE
      ) THEN
        RAISE EXCEPTION 'This optional workflow step has not been established as applicable';
      END IF;
      IF EXISTS (
        SELECT 1
        FROM unnest(NEW.depends_on) AS deps(dependency)
        LEFT JOIN public.scientific_workflow_steps prerequisite
          ON prerequisite.organisation_id=NEW.organisation_id
         AND prerequisite.workflow_instance_id=NEW.workflow_instance_id
         AND prerequisite.step_key=deps.dependency
        WHERE prerequisite.id IS NULL
           OR prerequisite.status NOT IN ('completed','waived','not_applicable')
      ) THEN
        RAISE EXCEPTION 'Workflow prerequisites are not complete';
      END IF;
      IF EXISTS (
        SELECT 1 FROM unnest(NEW.required_facts) AS reqs(required_fact)
        LEFT JOIN public.scientific_workflow_facts fact
          ON fact.organisation_id=NEW.organisation_id
         AND fact.workflow_instance_id=NEW.workflow_instance_id
         AND fact.fact_key=reqs.required_fact
        WHERE fact.id IS NULL OR fact.value IS NOT TRUE
      ) THEN
        RAISE EXCEPTION 'Required workflow facts have not been established as true';
      END IF;
    END IF;

    IF NEW.status='completed' THEN
      IF jsonb_array_length(NEW.output_refs)=0 THEN
        RAISE EXCEPTION 'A workflow step cannot be completed without at least one recorded output reference';
      END IF;
      NEW.completed_by := auth.uid();
      NEW.completed_at := now();
    ELSE
      NEW.completed_by := NULL;
      NEW.completed_at := NULL;
    END IF;

    IF NEW.status='failed' THEN
      IF length(trim(COALESCE(NEW.failure_rationale,''))) < 8 THEN
        RAISE EXCEPTION 'A failed workflow step requires a documented failure rationale of at least 8 characters';
      END IF;
    ELSE
      NEW.failure_rationale := NULL;
    END IF;

    IF NEW.status IN ('in_progress','queued','running') THEN
      NEW.started_at := COALESCE(OLD.started_at,now());
    ELSE
      NEW.started_at := OLD.started_at;
    END IF;
    IF NEW.status <> 'waived' THEN NEW.waiver_rationale := NULL; END IF;
  END IF;

  IF NEW.input_refs IS DISTINCT FROM OLD.input_refs
     OR NEW.output_refs IS DISTINCT FROM OLD.output_refs
     OR NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN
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

CREATE OR REPLACE FUNCTION private.capture_scientific_workflow_step_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_type text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_event_type := CASE NEW.status
      WHEN 'available' THEN 'step_unblocked'
      WHEN 'blocked' THEN 'step_blocked'
      WHEN 'not_applicable' THEN 'step_marked_not_applicable'
      WHEN 'in_progress' THEN 'step_started'
      WHEN 'queued' THEN 'step_queued'
      WHEN 'running' THEN 'step_running'
      WHEN 'review_required' THEN 'review_requested'
      WHEN 'completed' THEN CASE WHEN NEW.step_type='review' THEN 'review_completed' ELSE 'step_completed' END
      WHEN 'failed' THEN 'step_failed'
      WHEN 'waived' THEN 'step_waived'
      ELSE NULL
    END;

    IF v_event_type IS NOT NULL THEN
      INSERT INTO public.scientific_workflow_events (
        organisation_id,workflow_instance_id,workflow_step_id,event_type,
        from_status,to_status,details,actor_id
      ) VALUES (
        NEW.organisation_id,NEW.workflow_instance_id,NEW.id,v_event_type,
        OLD.status,NEW.status,
        jsonb_build_object(
          'stepKey',NEW.step_key,'waiverRationale',NEW.waiver_rationale,
          'failureRationale',NEW.failure_rationale,'outputRefs',NEW.output_refs
        ),
        auth.uid()
      );
    END IF;
  END IF;

  IF NEW.input_refs IS DISTINCT FROM OLD.input_refs THEN
    INSERT INTO public.scientific_workflow_events (
      organisation_id,workflow_instance_id,workflow_step_id,event_type,details,actor_id
    ) VALUES (
      NEW.organisation_id,NEW.workflow_instance_id,NEW.id,'inputs_attached',
      jsonb_build_object('stepKey',NEW.step_key,'inputRefs',NEW.input_refs),auth.uid()
    );
  END IF;

  IF NEW.output_refs IS DISTINCT FROM OLD.output_refs THEN
    INSERT INTO public.scientific_workflow_events (
      organisation_id,workflow_instance_id,workflow_step_id,event_type,details,actor_id
    ) VALUES (
      NEW.organisation_id,NEW.workflow_instance_id,NEW.id,'outputs_attached',
      jsonb_build_object('stepKey',NEW.step_key,'outputRefs',NEW.output_refs),auth.uid()
    );
  END IF;

  IF NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN
    INSERT INTO public.scientific_workflow_events (
      organisation_id,workflow_instance_id,workflow_step_id,event_type,details,actor_id
    ) VALUES (
      NEW.organisation_id,NEW.workflow_instance_id,NEW.id,'engine_job_linked',
      jsonb_build_object('stepKey',NEW.step_key,'engineJobId',NEW.engine_job_id),auth.uid()
    );
  END IF;

  IF pg_trigger_depth() = 1 AND NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM private.recompute_scientific_workflow_readiness(
      NEW.organisation_id,NEW.workflow_instance_id
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.capture_scientific_workflow_instance_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_type text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_event_type := CASE NEW.status
      WHEN 'blocked' THEN 'workflow_blocked'
      WHEN 'active' THEN CASE WHEN OLD.status='blocked' THEN 'workflow_activated' ELSE NULL END
      WHEN 'failed' THEN 'workflow_failed'
      WHEN 'completed' THEN 'workflow_completed'
      WHEN 'cancelled' THEN 'workflow_cancelled'
      ELSE NULL
    END;
    IF v_event_type IS NOT NULL THEN
      INSERT INTO public.scientific_workflow_events (
        organisation_id,workflow_instance_id,event_type,from_status,to_status,details,actor_id
      ) VALUES (
        NEW.organisation_id,NEW.id,v_event_type,OLD.status,NEW.status,
        jsonb_build_object('templateKey',NEW.template_key,'templateVersion',NEW.template_version),
        auth.uid()
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_step_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_scientific_workflow_step_event() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_scientific_workflow_instance_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scientific_workflow_steps_guard_update
  BEFORE UPDATE ON public.scientific_workflow_steps
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_step_update();
CREATE TRIGGER scientific_workflow_steps_capture_event
  AFTER UPDATE ON public.scientific_workflow_steps
  FOR EACH ROW EXECUTE FUNCTION private.capture_scientific_workflow_step_event();
CREATE TRIGGER scientific_workflow_instances_capture_event
  AFTER UPDATE ON public.scientific_workflow_instances
  FOR EACH ROW EXECUTE FUNCTION private.capture_scientific_workflow_instance_event();

-- ---------------------------------------------------------------------------
-- Publish the first complete set of reusable research workflow templates.
-- Templates are scaffolds: they express prerequisites and evidence gates, not
-- automatic scientific conclusions or a claim that an engine has executed.
-- ---------------------------------------------------------------------------

WITH templates(workflow_key,discipline,title,objective,description,definition) AS (
  VALUES
  (
    'biological_target_assessment','biological_intelligence',
    'Biological target assessment',
    'Assess a disease-relevant biological target using traceable organism, sequence, structure and target evidence.',
    'A reusable pathway for framing a target hypothesis, validating its biological context and documenting evidence limitations.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"frame_research_question","title":"Frame the research question","discipline":"biological_intelligence","stepType":"research","requires":["research_question.approved"]},
        {"key":"establish_organism_context","title":"Establish organism and disease context","discipline":"biological_intelligence","stepType":"research","dependsOn":["frame_research_question"],"requires":["organism.identified","disease_context.documented"]},
        {"key":"register_target_hypothesis","title":"Register the target hypothesis","discipline":"biological_intelligence","stepType":"research","dependsOn":["establish_organism_context"],"requires":["target.hypothesis_registered"]},
        {"key":"validate_target_sequence","title":"Validate target sequence and provenance","discipline":"biological_intelligence","stepType":"computation","dependsOn":["register_target_hypothesis"],"requires":["sequence.available","sequence.source_verified","sequence.validated"]},
        {"key":"assess_target_structure","title":"Assess target structure","discipline":"structural_bioinformatics","stepType":"computation","dependsOn":["validate_target_sequence"],"optionalWhen":"structure.analysis_requested","requires":["structure.available","structure.source_verified"]},
        {"key":"review_target_evidence","title":"Review target evidence and uncertainty","discipline":"biological_intelligence","stepType":"review","dependsOn":["validate_target_sequence","assess_target_structure"],"requires":["target.evidence_reviewed","target.limitations_recorded"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'vaccine_antigen_immunoinformatics','vaccine_research',
    'Vaccine antigen and immunoinformatics assessment',
    'Assess an antigen hypothesis through sequence validation, epitope prediction, population context and scientific review.',
    'A vaccine research pathway that keeps computational predictions distinct from experimentally demonstrated immunogenicity.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"define_vaccine_research_scope","title":"Define pathogen and vaccine research scope","discipline":"vaccine_research","stepType":"research","requires":["research_question.approved","pathogen.context_defined"]},
        {"key":"register_antigen_hypothesis","title":"Register antigen hypothesis","discipline":"vaccine_research","stepType":"research","dependsOn":["define_vaccine_research_scope"],"requires":["antigen.hypothesis_registered"]},
        {"key":"validate_antigen_sequence","title":"Validate antigen sequence and provenance","discipline":"biological_intelligence","stepType":"computation","dependsOn":["register_antigen_hypothesis"],"requires":["antigen.sequence_available","sequence.validated","sequence.source_verified"]},
        {"key":"run_mhc_predictions","title":"Run MHC binding predictions","discipline":"immunoinformatics","stepType":"computation","dependsOn":["validate_antigen_sequence"],"requires":["hla.alleles_selected","prediction.method_selected"]},
        {"key":"review_epitope_evidence","title":"Review epitope evidence and liabilities","discipline":"immunoinformatics","stepType":"review","dependsOn":["run_mhc_predictions"],"requires":["epitopes.reviewed","prediction.limitations_recorded"]},
        {"key":"estimate_population_coverage","title":"Estimate population coverage","discipline":"immunoinformatics","stepType":"computation","dependsOn":["review_epitope_evidence"],"optionalWhen":"population.coverage_requested","requires":["population.hla_frequency_dataset_available"]},
        {"key":"review_antigen_construct","title":"Review antigen construct and experimental follow-up","discipline":"vaccine_research","stepType":"decision","dependsOn":["review_epitope_evidence","estimate_population_coverage"],"requires":["construct.design_reviewed","experimental.follow_up_defined"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'therapeutic_molecular_discovery','therapeutic_discovery',
    'Therapeutic and molecular discovery',
    'Connect a target hypothesis to chemical identity, molecular analysis, optional structure-based modelling and candidate review.',
    'A small-molecule pathway with explicit chemical, structural and computational evidence gates.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"establish_target_mechanism","title":"Establish target and mechanism hypothesis","discipline":"therapeutic_discovery","stepType":"research","requires":["target.hypothesis_registered","target.mechanism_evidence_reviewed"]},
        {"key":"register_compound_set","title":"Register and qualify compound set","discipline":"cheminformatics","stepType":"research","dependsOn":["establish_target_mechanism"],"requires":["compound_set.registered","compound.identities_validated"]},
        {"key":"analyse_chemical_properties","title":"Analyse chemical identity and properties","discipline":"cheminformatics","stepType":"computation","dependsOn":["register_compound_set"],"requires":["chemical.standardisation_reviewed","chemical.descriptors_available"]},
        {"key":"prepare_target_structure","title":"Prepare target structure","discipline":"structural_bioinformatics","stepType":"computation","dependsOn":["establish_target_mechanism"],"optionalWhen":"structure.preparation_requested","requires":["target.structure_available","receptor.prepared"]},
        {"key":"perform_molecular_modelling","title":"Perform molecular modelling","discipline":"molecular_modelling","stepType":"computation","dependsOn":["analyse_chemical_properties","prepare_target_structure"],"optionalWhen":"molecular_modelling.requested","requires":["ligand.prepared","modelling.parameters_reviewed"]},
        {"key":"review_candidate_evidence","title":"Review candidate evidence and liabilities","discipline":"therapeutic_discovery","stepType":"decision","dependsOn":["analyse_chemical_properties","prepare_target_structure","perform_molecular_modelling"],"requires":["candidate.evidence_reviewed","candidate.liabilities_recorded","candidate.next_experiment_defined"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'diagnostic_assay_development','diagnostic_research',
    'Diagnostic assay development',
    'Define intended use, biomarker rationale, reference method, analytical validation plan and evidence review.',
    'A diagnostic development pathway that distinguishes analytical performance from clinical validity and clinical utility.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"define_intended_use","title":"Define intended use and population","discipline":"diagnostic_research","stepType":"research","requires":["diagnostic.intended_use_defined","population.defined","sample_type.defined"]},
        {"key":"assess_biomarker_evidence","title":"Assess biomarker rationale and evidence","discipline":"diagnostic_research","stepType":"research","dependsOn":["define_intended_use"],"requires":["biomarker.hypothesis_registered","biomarker.evidence_reviewed"]},
        {"key":"define_reference_method","title":"Define reference method","discipline":"diagnostic_research","stepType":"research","dependsOn":["assess_biomarker_evidence"],"requires":["reference_method.defined"]},
        {"key":"approve_analytical_validation_plan","title":"Approve analytical validation plan","discipline":"diagnostic_research","stepType":"review","dependsOn":["define_reference_method"],"requires":["analytical.validation_plan_approved","acceptance.criteria_defined"]},
        {"key":"execute_pilot_assay","title":"Execute pilot assay and capture raw data","discipline":"experimental_research","stepType":"experiment","dependsOn":["approve_analytical_validation_plan"],"requires":["assay.protocol_versioned","assay.controls_defined","assay.replicates_defined","assay.data_available"]},
        {"key":"review_analytical_performance","title":"Review analytical performance and limitations","discipline":"diagnostic_research","stepType":"review","dependsOn":["execute_pilot_assay"],"requires":["assay.qc_reviewed","analytical.performance_estimated","limitations.recorded"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'experimental_validation','experimental_research',
    'Experimental validation',
    'Plan, execute and review an experiment with versioned protocols, controls, replicates, raw observations and limitations.',
    'A reusable experimental pathway that preserves negative findings, deviations and independent review.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"define_hypothesis_endpoints","title":"Define hypothesis and measurable endpoints","discipline":"experimental_research","stepType":"research","requires":["hypothesis.registered","endpoints.defined"]},
        {"key":"version_experimental_protocol","title":"Version protocol, controls and replicates","discipline":"experimental_research","stepType":"research","dependsOn":["define_hypothesis_endpoints"],"requires":["protocol.versioned","controls.defined","replicates.defined","acceptance.criteria_defined"]},
        {"key":"qualify_samples_and_materials","title":"Qualify samples and materials","discipline":"experimental_research","stepType":"research","dependsOn":["version_experimental_protocol"],"requires":["samples.qualified","materials.qualified"]},
        {"key":"execute_experiment","title":"Execute experiment and capture raw observations","discipline":"experimental_research","stepType":"experiment","dependsOn":["qualify_samples_and_materials"],"requires":["experiment.performed","raw_data.captured","deviations.recorded"]},
        {"key":"perform_quality_review","title":"Perform data quality review","discipline":"experimental_research","stepType":"review","dependsOn":["execute_experiment"],"requires":["qc.reviewed","replicate.integrity_reviewed"]},
        {"key":"analyse_and_interpret_results","title":"Analyse results and record limitations","discipline":"experimental_research","stepType":"computation","dependsOn":["perform_quality_review"],"requires":["analysis.completed","limitations.recorded"]},
        {"key":"independent_experimental_review","title":"Complete independent scientific review","discipline":"experimental_research","stepType":"review","dependsOn":["analyse_and_interpret_results"],"requires":["reviewer.assigned","independent.review_completed"]}
      ]
    }
    $json$::jsonb
  )
)
INSERT INTO public.scientific_workflow_templates (
  workflow_key,version,discipline,title,objective,description,definition,
  definition_sha256,status,published_at
)
SELECT
  workflow_key,1,discipline,title,objective,description,definition,
  encode(extensions.digest(convert_to(definition::text,'UTF8'),'sha256'),'hex'),
  'published',now()
FROM templates
ON CONFLICT (workflow_key,version) DO NOTHING;

COMMENT ON TABLE public.scientific_workflow_facts IS
  'Explicit, organisation-scoped Boolean facts that satisfy or block workflow prerequisites. Unknown facts are absent; false is an explicit negative finding.';
COMMENT ON COLUMN public.scientific_workflow_steps.depends_on IS
  'Typed prerequisite step keys. A dependency is satisfied only by completed, waived or not_applicable status.';
COMMENT ON COLUMN public.scientific_workflow_steps.required_facts IS
  'Typed Boolean fact keys that must be explicitly true before a step can start.';
COMMENT ON COLUMN public.scientific_workflow_steps.optional_when IS
  'Optional branch applicability fact. True activates the step; false marks it not_applicable; unknown blocks it.';
),
  ADD CONSTRAINT scientific_workflow_steps_failure_rationale_check
  CHECK (status <> 'failed' OR length(trim(COALESCE(failure_rationale,''))) >= 8);

          ))
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_definition->'steps') AS item(step)
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(step->'dependsOn','[]'::jsonb)) AS dep(value)
    WHERE jsonb_typeof(dep.value) <> 'string'
       OR NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(p_definition->'steps') AS candidate(value)
         WHERE candidate.value->>'key' = dep.value #>> '{}'
       )
       OR dep.value #>> '{}' = step->>'key'
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_definition->'steps') AS item(step)
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(step->'requires','[]'::jsonb)) AS req(value)
    WHERE jsonb_typeof(req.value) <> 'string'
       OR COALESCE(req.value #>> '{}','') !~ '^[a-z][a-z0-9_.-]{1,127}$'
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    WITH RECURSIVE step_defs AS (
      SELECT value->>'key' AS step_key, value->'dependsOn' AS deps
      FROM jsonb_array_elements(p_definition->'steps')
    ),
    edges AS (
      SELECT s.step_key, dep.value AS dependency
      FROM step_defs s
      CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(s.deps,'[]'::jsonb)) AS dep(value)
    ),
    walk AS (
      SELECT e.step_key AS start_key, e.dependency AS current_key,
             ARRAY[e.step_key,e.dependency]::text[] AS path,
             e.step_key = e.dependency AS has_cycle
      FROM edges e
      UNION ALL
      SELECT w.start_key, e.dependency, w.path || e.dependency,
             e.dependency = ANY(w.path)
      FROM walk w
      JOIN edges e ON e.step_key = w.current_key
      WHERE NOT w.has_cycle
    )
    SELECT 1 FROM walk WHERE has_cycle
  ) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION private.validate_scientific_workflow_template_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.scientific_workflow_definition_is_valid(NEW.definition) THEN
    RAISE EXCEPTION 'Workflow template definition is invalid';
  END IF;
  IF NEW.definition_sha256 <> encode(
    extensions.digest(convert_to(NEW.definition::text, 'UTF8'), 'sha256'), 'hex'
  ) THEN
    RAISE EXCEPTION 'Workflow template definition checksum does not match its definition';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.scientific_workflow_definition_is_valid(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.validate_scientific_workflow_template_insert() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER scientific_workflow_templates_validate_insert
  BEFORE INSERT ON public.scientific_workflow_templates
  FOR EACH ROW EXECUTE FUNCTION private.validate_scientific_workflow_template_insert();

-- ---------------------------------------------------------------------------
-- Instance creation: exact published template snapshot -> complete step set
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_instance_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_template public.scientific_workflow_templates%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    NEW.organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to start a workflow in this organisation';
  END IF;

  IF NEW.started_by IS NOT NULL AND NEW.started_by <> auth.uid() THEN
    RAISE EXCEPTION 'Workflow starter must be the authenticated user';
  END IF;

  SELECT * INTO v_template
  FROM public.scientific_workflow_templates
  WHERE id = NEW.template_id
    AND workflow_key = NEW.template_key
    AND version = NEW.template_version
    AND status = 'published';

  IF NOT FOUND OR NEW.definition_snapshot IS DISTINCT FROM v_template.definition THEN
    RAISE EXCEPTION 'Workflow instance must pin the exact definition of a published template version';
  END IF;

  IF NOT private.scientific_workflow_definition_is_valid(NEW.definition_snapshot) THEN
    RAISE EXCEPTION 'Workflow definition snapshot is invalid';
  END IF;

  IF v_template.definition_sha256 <> encode(
    extensions.digest(convert_to(NEW.definition_snapshot::text, 'UTF8'), 'sha256'), 'hex'
  ) THEN
    RAISE EXCEPTION 'Workflow definition checksum verification failed';
  END IF;

  NEW.started_by := auth.uid();
  NEW.started_at := now();
  NEW.status := 'active';
  NEW.completed_at := NULL;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.create_scientific_workflow_steps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_step jsonb;
  v_depends text[];
  v_required text[];
  v_optional text;
  v_status text;
  v_reasons jsonb;
  v_step_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    NEW.organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN
    RAISE EXCEPTION 'Workflow creation requires an authorised organisation member';
  END IF;

  FOR v_step IN
    SELECT value FROM jsonb_array_elements(NEW.definition_snapshot->'steps') AS items(value)
  LOOP
    SELECT COALESCE(array_agg(value), ARRAY[]::text[]) INTO v_depends
    FROM jsonb_array_elements_text(COALESCE(v_step->'dependsOn','[]'::jsonb)) AS dep_items(value);

    SELECT COALESCE(array_agg(value), ARRAY[]::text[]) INTO v_required
    FROM jsonb_array_elements_text(COALESCE(v_step->'requires','[]'::jsonb)) AS dep_items(value);

    v_optional := v_step->>'optionalWhen';
    v_status := CASE
      WHEN v_optional IS NOT NULL OR cardinality(v_depends) > 0 OR cardinality(v_required) > 0 THEN 'blocked'
      ELSE 'available'
    END;

    SELECT COALESCE(jsonb_agg(reason), '[]'::jsonb) INTO v_reasons
    FROM (
      SELECT 'Complete prerequisite step: ' || dependency AS reason
      FROM unnest(v_depends) AS deps(dependency)
      UNION ALL
      SELECT 'Required input has not been established: ' || requirement AS reason
      FROM unnest(v_required) AS reqs(requirement)
      UNION ALL
      SELECT 'Applicability has not been established: ' || v_optional AS reason
      WHERE v_optional IS NOT NULL
    ) AS reasons;

    INSERT INTO public.scientific_workflow_steps (
      organisation_id, workflow_instance_id, step_key, title, discipline, step_type,
      definition_snapshot, status, prerequisite_snapshot, blocked_reasons,
      depends_on, required_facts, optional_when
    ) VALUES (
      NEW.organisation_id, NEW.id, v_step->>'key', v_step->>'title',
      v_step->>'discipline', v_step->>'stepType', v_step, v_status,
      jsonb_build_object('dependsOn',to_jsonb(v_depends),'requires',to_jsonb(v_required),'optionalWhen',v_optional),
      CASE WHEN v_status='blocked' THEN v_reasons ELSE '[]'::jsonb END,
      v_depends, v_required, v_optional
    ) RETURNING id INTO v_step_id;

    INSERT INTO public.scientific_workflow_events (
      organisation_id, workflow_instance_id, workflow_step_id, event_type, to_status,
      details, actor_id
    ) VALUES (
      NEW.organisation_id, NEW.id, v_step_id, 'step_created', v_status,
      jsonb_build_object('stepKey',v_step->>'key','stepType',v_step->>'stepType'),
      auth.uid()
    );
  END LOOP;

  INSERT INTO public.scientific_workflow_events (
    organisation_id, workflow_instance_id, event_type, to_status, details, actor_id
  ) VALUES (
    NEW.organisation_id, NEW.id, 'workflow_started', NEW.status,
    jsonb_build_object('templateKey',NEW.template_key,'templateVersion',NEW.template_version),
    auth.uid()
  );

  PERFORM private.recompute_scientific_workflow_readiness(NEW.organisation_id,NEW.id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_instance_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.create_scientific_workflow_steps() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scientific_workflow_instances_guard_insert
  BEFORE INSERT ON public.scientific_workflow_instances
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_instance_insert();
CREATE TRIGGER scientific_workflow_instances_create_steps
  AFTER INSERT ON public.scientific_workflow_instances
  FOR EACH ROW EXECUTE FUNCTION private.create_scientific_workflow_steps();

-- ---------------------------------------------------------------------------
-- Persisted fact guard and deterministic readiness recomputation
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_fact()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    NEW.organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to record workflow facts';
  END IF;
  IF TG_OP = 'UPDATE' AND (
    NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organisation_id IS DISTINCT FROM OLD.organisation_id
    OR NEW.workflow_instance_id IS DISTINCT FROM OLD.workflow_instance_id
    OR NEW.fact_key IS DISTINCT FROM OLD.fact_key
  ) THEN
    RAISE EXCEPTION 'Workflow fact identity and scope are immutable';
  END IF;
  NEW.recorded_by := auth.uid();
  NEW.recorded_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.recompute_scientific_workflow_readiness(
  p_organisation_id uuid,
  p_workflow_instance_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_step record;
  v_optional boolean;
  v_status text;
  v_reasons jsonb;
  v_all_terminal boolean;
  v_any_review boolean;
  v_any_failed boolean;
  v_all_blocked boolean;
  v_instance_status text;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    p_organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to recalculate workflow readiness';
  END IF;

  FOR v_step IN
    SELECT * FROM public.scientific_workflow_steps
    WHERE organisation_id = p_organisation_id
      AND workflow_instance_id = p_workflow_instance_id
      AND status IN ('blocked','available','not_applicable')
    ORDER BY created_at, step_key
  LOOP
    v_optional := NULL;
    IF v_step.optional_when IS NOT NULL THEN
      SELECT value INTO v_optional
      FROM public.scientific_workflow_facts
      WHERE organisation_id = p_organisation_id
        AND workflow_instance_id = p_workflow_instance_id
        AND fact_key = v_step.optional_when;
    END IF;

    IF v_step.optional_when IS NOT NULL AND v_optional IS FALSE THEN
      v_status := 'not_applicable';
      v_reasons := '[]'::jsonb;
    ELSIF v_step.optional_when IS NOT NULL AND v_optional IS DISTINCT FROM TRUE THEN
      v_status := 'blocked';
      v_reasons := jsonb_build_array(
        'Applicability has not been established: ' || v_step.optional_when || '.'
      );
    ELSE
      SELECT COALESCE(jsonb_agg(reason), '[]'::jsonb) INTO v_reasons
      FROM (
        SELECT 'Complete prerequisite step: ' || dependency AS reason
        FROM unnest(v_step.depends_on) AS deps(dependency)
        LEFT JOIN public.scientific_workflow_steps prerequisite
          ON prerequisite.organisation_id = p_organisation_id
         AND prerequisite.workflow_instance_id = p_workflow_instance_id
         AND prerequisite.step_key = deps.dependency
        WHERE prerequisite.id IS NULL
           OR prerequisite.status NOT IN ('completed','waived','not_applicable')
        UNION ALL
        SELECT CASE
          WHEN fact.value IS FALSE THEN 'Required input is confirmed absent: ' || required_fact || '.'
          ELSE 'Required input has not been established: ' || required_fact || '.'
        END AS reason
        FROM unnest(v_step.required_facts) AS reqs(required_fact)
        LEFT JOIN public.scientific_workflow_facts fact
          ON fact.organisation_id = p_organisation_id
         AND fact.workflow_instance_id = p_workflow_instance_id
         AND fact.fact_key = reqs.required_fact
        WHERE fact.id IS NULL OR fact.value IS NOT TRUE
      ) AS blocked;

      v_status := CASE WHEN jsonb_array_length(v_reasons) > 0 THEN 'blocked' ELSE 'available' END;
    END IF;

    IF v_status IS DISTINCT FROM v_step.status
       OR v_reasons IS DISTINCT FROM v_step.blocked_reasons THEN
      UPDATE public.scientific_workflow_steps
      SET status = v_status, blocked_reasons = v_reasons
      WHERE id = v_step.id AND organisation_id = p_organisation_id;
    END IF;
  END LOOP;

  SELECT
    COALESCE(bool_and(status IN ('completed','waived','not_applicable')),false),
    COALESCE(bool_or(status='review_required'),false),
    COALESCE(bool_or(status='failed'),false),
    COALESCE(bool_and(status IN ('blocked','failed','not_applicable')),false)
  INTO v_all_terminal,v_any_review,v_any_failed,v_all_blocked
  FROM public.scientific_workflow_steps
  WHERE organisation_id=p_organisation_id AND workflow_instance_id=p_workflow_instance_id;

  v_instance_status := CASE
    WHEN v_all_terminal THEN 'completed'
    WHEN v_any_review THEN 'review_required'
    WHEN v_all_blocked AND v_any_failed THEN 'failed'
    WHEN v_all_blocked THEN 'blocked'
    ELSE 'active'
  END;

  UPDATE public.scientific_workflow_instances
  SET status = v_instance_status,
      completed_at = CASE WHEN v_instance_status='completed' THEN COALESCE(completed_at,now()) ELSE NULL END
  WHERE id=p_workflow_instance_id AND organisation_id=p_organisation_id
    AND status NOT IN ('cancelled','archived')
    AND (status IS DISTINCT FROM v_instance_status
      OR (v_instance_status='completed' AND completed_at IS NULL)
      OR (v_instance_status<>'completed' AND completed_at IS NOT NULL));
END;
$$;

CREATE OR REPLACE FUNCTION private.capture_scientific_workflow_fact_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.scientific_workflow_events (
    organisation_id, workflow_instance_id, event_type, details, actor_id
  ) VALUES (
    NEW.organisation_id, NEW.workflow_instance_id, 'fact_recorded',
    jsonb_build_object(
      'factKey',NEW.fact_key,'value',NEW.value,'rationale',NEW.rationale,
      'evidenceRefs',NEW.evidence_refs,'previousValue',
      CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD.value) ELSE 'null'::jsonb END,
      'previousRationale',CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD.rationale) ELSE 'null'::jsonb END,
      'previousEvidenceRefs',CASE WHEN TG_OP='UPDATE' THEN OLD.evidence_refs ELSE '[]'::jsonb END
    ),
    auth.uid()
  );

  PERFORM private.recompute_scientific_workflow_readiness(
    NEW.organisation_id, NEW.workflow_instance_id
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_fact() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.recompute_scientific_workflow_readiness(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_scientific_workflow_fact_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scientific_workflow_facts_guard
  BEFORE INSERT OR UPDATE ON public.scientific_workflow_facts
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_fact();
CREATE TRIGGER scientific_workflow_facts_capture_event
  AFTER INSERT OR UPDATE ON public.scientific_workflow_facts
  FOR EACH ROW EXECUTE FUNCTION private.capture_scientific_workflow_fact_event();

-- ---------------------------------------------------------------------------
-- Guarded step transitions and append-only transition events
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_step_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_allowed boolean := false;
BEGIN
  IF ROW(
    NEW.organisation_id,NEW.workflow_instance_id,NEW.step_key,NEW.title,
    NEW.discipline,NEW.step_type,NEW.definition_snapshot,NEW.depends_on,
    NEW.required_facts,NEW.optional_when,NEW.prerequisite_snapshot,NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.organisation_id,OLD.workflow_instance_id,OLD.step_key,OLD.title,
    OLD.discipline,OLD.step_type,OLD.definition_snapshot,OLD.depends_on,
    OLD.required_facts,OLD.optional_when,OLD.prerequisite_snapshot,OLD.created_at
  ) THEN
    RAISE EXCEPTION 'Workflow step identity and definition snapshot are immutable';
  END IF;

  IF auth.uid() IS NULL OR NOT private.is_org_member(NEW.organisation_id) THEN
    RAISE EXCEPTION 'You are not authorised to update this workflow step';
  END IF;

  IF NEW.blocked_reasons IS DISTINCT FROM OLD.blocked_reasons AND pg_trigger_depth() <= 1 THEN
    RAISE EXCEPTION 'Workflow blocked reasons are system-managed';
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
    NEW.completed_by IS DISTINCT FROM OLD.completed_by
    OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
    OR NEW.started_at IS DISTINCT FROM OLD.started_at
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  ) THEN
    RAISE EXCEPTION 'Workflow step lifecycle timestamps and actors are system-managed';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- blocked/available/not_applicable are calculated states. They may only be
    -- changed by the nested readiness-recomputation trigger.
    IF pg_trigger_depth() > 1 AND NEW.status IN ('blocked','available','not_applicable') THEN
      RETURN NEW;
    END IF;
    IF NEW.status IN ('blocked','available','not_applicable') THEN
      RAISE EXCEPTION 'Workflow readiness states are calculated from dependencies and facts';
    END IF;

    CASE OLD.status
      WHEN 'available' THEN v_allowed := NEW.status IN ('in_progress','queued','waived');
      WHEN 'in_progress' THEN v_allowed := NEW.status IN ('queued','running','review_required','completed','failed','waived');
      WHEN 'queued' THEN v_allowed := NEW.status IN ('running','failed');
      WHEN 'running' THEN v_allowed := NEW.status IN ('review_required','completed','failed');
      WHEN 'review_required' THEN v_allowed := NEW.status IN ('completed','failed','in_progress');
      WHEN 'failed' THEN v_allowed := NEW.status IN ('in_progress','waived');
      WHEN 'blocked' THEN v_allowed := NEW.status = 'waived';
      ELSE v_allowed := false;
    END CASE;
    IF NOT v_allowed THEN
      RAISE EXCEPTION 'Invalid workflow step transition: % -> %', OLD.status, NEW.status;
    END IF;

    IF NEW.status = 'waived' THEN
      IF length(trim(COALESCE(NEW.waiver_rationale,''))) < 8 THEN
        RAISE EXCEPTION 'A waiver requires a documented rationale of at least 8 characters';
      END IF;
      IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator']) THEN
        RAISE EXCEPTION 'Only an organisation owner, administrator or principal investigator may waive a step';
      END IF;
    ELSE
      IF NEW.step_type='review' THEN
        IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator','reviewer']) THEN
          RAISE EXCEPTION 'Only a reviewer or programme lead may work on a review step';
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
        SELECT 1 FROM public.scientific_workflow_facts
        WHERE organisation_id=NEW.organisation_id
          AND workflow_instance_id=NEW.workflow_instance_id
          AND fact_key=NEW.optional_when AND value IS TRUE
      ) THEN
        RAISE EXCEPTION 'This optional workflow step has not been established as applicable';
      END IF;
      IF EXISTS (
        SELECT 1
        FROM unnest(NEW.depends_on) AS deps(dependency)
        LEFT JOIN public.scientific_workflow_steps prerequisite
          ON prerequisite.organisation_id=NEW.organisation_id
         AND prerequisite.workflow_instance_id=NEW.workflow_instance_id
         AND prerequisite.step_key=deps.dependency
        WHERE prerequisite.id IS NULL
           OR prerequisite.status NOT IN ('completed','waived','not_applicable')
      ) THEN
        RAISE EXCEPTION 'Workflow prerequisites are not complete';
      END IF;
      IF EXISTS (
        SELECT 1 FROM unnest(NEW.required_facts) AS reqs(required_fact)
        LEFT JOIN public.scientific_workflow_facts fact
          ON fact.organisation_id=NEW.organisation_id
         AND fact.workflow_instance_id=NEW.workflow_instance_id
         AND fact.fact_key=reqs.required_fact
        WHERE fact.id IS NULL OR fact.value IS NOT TRUE
      ) THEN
        RAISE EXCEPTION 'Required workflow facts have not been established as true';
      END IF;
    END IF;

    IF NEW.status='completed' THEN
      IF jsonb_array_length(NEW.output_refs)=0 THEN
        RAISE EXCEPTION 'A workflow step cannot be completed without at least one recorded output reference';
      END IF;
      NEW.completed_by := auth.uid();
      NEW.completed_at := now();
    ELSE
      NEW.completed_by := NULL;
      NEW.completed_at := NULL;
    END IF;

    IF NEW.status='failed' THEN
      IF length(trim(COALESCE(NEW.failure_rationale,''))) < 8 THEN
        RAISE EXCEPTION 'A failed workflow step requires a documented failure rationale of at least 8 characters';
      END IF;
    ELSE
      NEW.failure_rationale := NULL;
    END IF;

    IF NEW.status IN ('in_progress','queued','running') THEN
      NEW.started_at := COALESCE(OLD.started_at,now());
    ELSE
      NEW.started_at := OLD.started_at;
    END IF;
    IF NEW.status <> 'waived' THEN NEW.waiver_rationale := NULL; END IF;
  END IF;

  IF NEW.input_refs IS DISTINCT FROM OLD.input_refs
     OR NEW.output_refs IS DISTINCT FROM OLD.output_refs
     OR NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN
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

CREATE OR REPLACE FUNCTION private.capture_scientific_workflow_step_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_type text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_event_type := CASE NEW.status
      WHEN 'available' THEN 'step_unblocked'
      WHEN 'blocked' THEN 'step_blocked'
      WHEN 'not_applicable' THEN 'step_marked_not_applicable'
      WHEN 'in_progress' THEN 'step_started'
      WHEN 'queued' THEN 'step_queued'
      WHEN 'running' THEN 'step_running'
      WHEN 'review_required' THEN 'review_requested'
      WHEN 'completed' THEN CASE WHEN NEW.step_type='review' THEN 'review_completed' ELSE 'step_completed' END
      WHEN 'failed' THEN 'step_failed'
      WHEN 'waived' THEN 'step_waived'
      ELSE NULL
    END;

    IF v_event_type IS NOT NULL THEN
      INSERT INTO public.scientific_workflow_events (
        organisation_id,workflow_instance_id,workflow_step_id,event_type,
        from_status,to_status,details,actor_id
      ) VALUES (
        NEW.organisation_id,NEW.workflow_instance_id,NEW.id,v_event_type,
        OLD.status,NEW.status,
        jsonb_build_object(
          'stepKey',NEW.step_key,'waiverRationale',NEW.waiver_rationale,
          'failureRationale',NEW.failure_rationale,'outputRefs',NEW.output_refs
        ),
        auth.uid()
      );
    END IF;
  END IF;

  IF NEW.input_refs IS DISTINCT FROM OLD.input_refs THEN
    INSERT INTO public.scientific_workflow_events (
      organisation_id,workflow_instance_id,workflow_step_id,event_type,details,actor_id
    ) VALUES (
      NEW.organisation_id,NEW.workflow_instance_id,NEW.id,'inputs_attached',
      jsonb_build_object('stepKey',NEW.step_key,'inputRefs',NEW.input_refs),auth.uid()
    );
  END IF;

  IF NEW.output_refs IS DISTINCT FROM OLD.output_refs THEN
    INSERT INTO public.scientific_workflow_events (
      organisation_id,workflow_instance_id,workflow_step_id,event_type,details,actor_id
    ) VALUES (
      NEW.organisation_id,NEW.workflow_instance_id,NEW.id,'outputs_attached',
      jsonb_build_object('stepKey',NEW.step_key,'outputRefs',NEW.output_refs),auth.uid()
    );
  END IF;

  IF NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN
    INSERT INTO public.scientific_workflow_events (
      organisation_id,workflow_instance_id,workflow_step_id,event_type,details,actor_id
    ) VALUES (
      NEW.organisation_id,NEW.workflow_instance_id,NEW.id,'engine_job_linked',
      jsonb_build_object('stepKey',NEW.step_key,'engineJobId',NEW.engine_job_id),auth.uid()
    );
  END IF;

  IF pg_trigger_depth() = 1 AND NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM private.recompute_scientific_workflow_readiness(
      NEW.organisation_id,NEW.workflow_instance_id
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.capture_scientific_workflow_instance_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_type text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_event_type := CASE NEW.status
      WHEN 'blocked' THEN 'workflow_blocked'
      WHEN 'active' THEN CASE WHEN OLD.status='blocked' THEN 'workflow_activated' ELSE NULL END
      WHEN 'failed' THEN 'workflow_failed'
      WHEN 'completed' THEN 'workflow_completed'
      WHEN 'cancelled' THEN 'workflow_cancelled'
      ELSE NULL
    END;
    IF v_event_type IS NOT NULL THEN
      INSERT INTO public.scientific_workflow_events (
        organisation_id,workflow_instance_id,event_type,from_status,to_status,details,actor_id
      ) VALUES (
        NEW.organisation_id,NEW.id,v_event_type,OLD.status,NEW.status,
        jsonb_build_object('templateKey',NEW.template_key,'templateVersion',NEW.template_version),
        auth.uid()
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_step_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_scientific_workflow_step_event() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_scientific_workflow_instance_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scientific_workflow_steps_guard_update
  BEFORE UPDATE ON public.scientific_workflow_steps
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_step_update();
CREATE TRIGGER scientific_workflow_steps_capture_event
  AFTER UPDATE ON public.scientific_workflow_steps
  FOR EACH ROW EXECUTE FUNCTION private.capture_scientific_workflow_step_event();
CREATE TRIGGER scientific_workflow_instances_capture_event
  AFTER UPDATE ON public.scientific_workflow_instances
  FOR EACH ROW EXECUTE FUNCTION private.capture_scientific_workflow_instance_event();

-- ---------------------------------------------------------------------------
-- Publish the first complete set of reusable research workflow templates.
-- Templates are scaffolds: they express prerequisites and evidence gates, not
-- automatic scientific conclusions or a claim that an engine has executed.
-- ---------------------------------------------------------------------------

WITH templates(workflow_key,discipline,title,objective,description,definition) AS (
  VALUES
  (
    'biological_target_assessment','biological_intelligence',
    'Biological target assessment',
    'Assess a disease-relevant biological target using traceable organism, sequence, structure and target evidence.',
    'A reusable pathway for framing a target hypothesis, validating its biological context and documenting evidence limitations.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"frame_research_question","title":"Frame the research question","discipline":"biological_intelligence","stepType":"research","requires":["research_question.approved"]},
        {"key":"establish_organism_context","title":"Establish organism and disease context","discipline":"biological_intelligence","stepType":"research","dependsOn":["frame_research_question"],"requires":["organism.identified","disease_context.documented"]},
        {"key":"register_target_hypothesis","title":"Register the target hypothesis","discipline":"biological_intelligence","stepType":"research","dependsOn":["establish_organism_context"],"requires":["target.hypothesis_registered"]},
        {"key":"validate_target_sequence","title":"Validate target sequence and provenance","discipline":"biological_intelligence","stepType":"computation","dependsOn":["register_target_hypothesis"],"requires":["sequence.available","sequence.source_verified","sequence.validated"]},
        {"key":"assess_target_structure","title":"Assess target structure","discipline":"structural_bioinformatics","stepType":"computation","dependsOn":["validate_target_sequence"],"optionalWhen":"structure.analysis_requested","requires":["structure.available","structure.source_verified"]},
        {"key":"review_target_evidence","title":"Review target evidence and uncertainty","discipline":"biological_intelligence","stepType":"review","dependsOn":["validate_target_sequence","assess_target_structure"],"requires":["target.evidence_reviewed","target.limitations_recorded"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'vaccine_antigen_immunoinformatics','vaccine_research',
    'Vaccine antigen and immunoinformatics assessment',
    'Assess an antigen hypothesis through sequence validation, epitope prediction, population context and scientific review.',
    'A vaccine research pathway that keeps computational predictions distinct from experimentally demonstrated immunogenicity.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"define_vaccine_research_scope","title":"Define pathogen and vaccine research scope","discipline":"vaccine_research","stepType":"research","requires":["research_question.approved","pathogen.context_defined"]},
        {"key":"register_antigen_hypothesis","title":"Register antigen hypothesis","discipline":"vaccine_research","stepType":"research","dependsOn":["define_vaccine_research_scope"],"requires":["antigen.hypothesis_registered"]},
        {"key":"validate_antigen_sequence","title":"Validate antigen sequence and provenance","discipline":"biological_intelligence","stepType":"computation","dependsOn":["register_antigen_hypothesis"],"requires":["antigen.sequence_available","sequence.validated","sequence.source_verified"]},
        {"key":"run_mhc_predictions","title":"Run MHC binding predictions","discipline":"immunoinformatics","stepType":"computation","dependsOn":["validate_antigen_sequence"],"requires":["hla.alleles_selected","prediction.method_selected"]},
        {"key":"review_epitope_evidence","title":"Review epitope evidence and liabilities","discipline":"immunoinformatics","stepType":"review","dependsOn":["run_mhc_predictions"],"requires":["epitopes.reviewed","prediction.limitations_recorded"]},
        {"key":"estimate_population_coverage","title":"Estimate population coverage","discipline":"immunoinformatics","stepType":"computation","dependsOn":["review_epitope_evidence"],"optionalWhen":"population.coverage_requested","requires":["population.hla_frequency_dataset_available"]},
        {"key":"review_antigen_construct","title":"Review antigen construct and experimental follow-up","discipline":"vaccine_research","stepType":"decision","dependsOn":["review_epitope_evidence","estimate_population_coverage"],"requires":["construct.design_reviewed","experimental.follow_up_defined"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'therapeutic_molecular_discovery','therapeutic_discovery',
    'Therapeutic and molecular discovery',
    'Connect a target hypothesis to chemical identity, molecular analysis, optional structure-based modelling and candidate review.',
    'A small-molecule pathway with explicit chemical, structural and computational evidence gates.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"establish_target_mechanism","title":"Establish target and mechanism hypothesis","discipline":"therapeutic_discovery","stepType":"research","requires":["target.hypothesis_registered","target.mechanism_evidence_reviewed"]},
        {"key":"register_compound_set","title":"Register and qualify compound set","discipline":"cheminformatics","stepType":"research","dependsOn":["establish_target_mechanism"],"requires":["compound_set.registered","compound.identities_validated"]},
        {"key":"analyse_chemical_properties","title":"Analyse chemical identity and properties","discipline":"cheminformatics","stepType":"computation","dependsOn":["register_compound_set"],"requires":["chemical.standardisation_reviewed","chemical.descriptors_available"]},
        {"key":"prepare_target_structure","title":"Prepare target structure","discipline":"structural_bioinformatics","stepType":"computation","dependsOn":["establish_target_mechanism"],"optionalWhen":"structure.preparation_requested","requires":["target.structure_available","receptor.prepared"]},
        {"key":"perform_molecular_modelling","title":"Perform molecular modelling","discipline":"molecular_modelling","stepType":"computation","dependsOn":["analyse_chemical_properties","prepare_target_structure"],"optionalWhen":"molecular_modelling.requested","requires":["ligand.prepared","modelling.parameters_reviewed"]},
        {"key":"review_candidate_evidence","title":"Review candidate evidence and liabilities","discipline":"therapeutic_discovery","stepType":"decision","dependsOn":["analyse_chemical_properties","prepare_target_structure","perform_molecular_modelling"],"requires":["candidate.evidence_reviewed","candidate.liabilities_recorded","candidate.next_experiment_defined"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'diagnostic_assay_development','diagnostic_research',
    'Diagnostic assay development',
    'Define intended use, biomarker rationale, reference method, analytical validation plan and evidence review.',
    'A diagnostic development pathway that distinguishes analytical performance from clinical validity and clinical utility.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"define_intended_use","title":"Define intended use and population","discipline":"diagnostic_research","stepType":"research","requires":["diagnostic.intended_use_defined","population.defined","sample_type.defined"]},
        {"key":"assess_biomarker_evidence","title":"Assess biomarker rationale and evidence","discipline":"diagnostic_research","stepType":"research","dependsOn":["define_intended_use"],"requires":["biomarker.hypothesis_registered","biomarker.evidence_reviewed"]},
        {"key":"define_reference_method","title":"Define reference method","discipline":"diagnostic_research","stepType":"research","dependsOn":["assess_biomarker_evidence"],"requires":["reference_method.defined"]},
        {"key":"approve_analytical_validation_plan","title":"Approve analytical validation plan","discipline":"diagnostic_research","stepType":"review","dependsOn":["define_reference_method"],"requires":["analytical.validation_plan_approved","acceptance.criteria_defined"]},
        {"key":"execute_pilot_assay","title":"Execute pilot assay and capture raw data","discipline":"experimental_research","stepType":"experiment","dependsOn":["approve_analytical_validation_plan"],"requires":["assay.protocol_versioned","assay.controls_defined","assay.replicates_defined","assay.data_available"]},
        {"key":"review_analytical_performance","title":"Review analytical performance and limitations","discipline":"diagnostic_research","stepType":"review","dependsOn":["execute_pilot_assay"],"requires":["assay.qc_reviewed","analytical.performance_estimated","limitations.recorded"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'experimental_validation','experimental_research',
    'Experimental validation',
    'Plan, execute and review an experiment with versioned protocols, controls, replicates, raw observations and limitations.',
    'A reusable experimental pathway that preserves negative findings, deviations and independent review.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"define_hypothesis_endpoints","title":"Define hypothesis and measurable endpoints","discipline":"experimental_research","stepType":"research","requires":["hypothesis.registered","endpoints.defined"]},
        {"key":"version_experimental_protocol","title":"Version protocol, controls and replicates","discipline":"experimental_research","stepType":"research","dependsOn":["define_hypothesis_endpoints"],"requires":["protocol.versioned","controls.defined","replicates.defined","acceptance.criteria_defined"]},
        {"key":"qualify_samples_and_materials","title":"Qualify samples and materials","discipline":"experimental_research","stepType":"research","dependsOn":["version_experimental_protocol"],"requires":["samples.qualified","materials.qualified"]},
        {"key":"execute_experiment","title":"Execute experiment and capture raw observations","discipline":"experimental_research","stepType":"experiment","dependsOn":["qualify_samples_and_materials"],"requires":["experiment.performed","raw_data.captured","deviations.recorded"]},
        {"key":"perform_quality_review","title":"Perform data quality review","discipline":"experimental_research","stepType":"review","dependsOn":["execute_experiment"],"requires":["qc.reviewed","replicate.integrity_reviewed"]},
        {"key":"analyse_and_interpret_results","title":"Analyse results and record limitations","discipline":"experimental_research","stepType":"computation","dependsOn":["perform_quality_review"],"requires":["analysis.completed","limitations.recorded"]},
        {"key":"independent_experimental_review","title":"Complete independent scientific review","discipline":"experimental_research","stepType":"review","dependsOn":["analyse_and_interpret_results"],"requires":["reviewer.assigned","independent.review_completed"]}
      ]
    }
    $json$::jsonb
  )
)
INSERT INTO public.scientific_workflow_templates (
  workflow_key,version,discipline,title,objective,description,definition,
  definition_sha256,status,published_at
)
SELECT
  workflow_key,1,discipline,title,objective,description,definition,
  encode(extensions.digest(convert_to(definition::text,'UTF8'),'sha256'),'hex'),
  'published',now()
FROM templates
ON CONFLICT (workflow_key,version) DO NOTHING;

COMMENT ON TABLE public.scientific_workflow_facts IS
  'Explicit, organisation-scoped Boolean facts that satisfy or block workflow prerequisites. Unknown facts are absent; false is an explicit negative finding.';
COMMENT ON COLUMN public.scientific_workflow_steps.depends_on IS
  'Typed prerequisite step keys. A dependency is satisfied only by completed, waived or not_applicable status.';
COMMENT ON COLUMN public.scientific_workflow_steps.required_facts IS
  'Typed Boolean fact keys that must be explicitly true before a step can start.';
COMMENT ON COLUMN public.scientific_workflow_steps.optional_when IS
  'Optional branch applicability fact. True activates the step; false marks it not_applicable; unknown blocks it.';
),
  ADD CONSTRAINT scientific_workflow_steps_failure_rationale_check
  CHECK (status <> 'failed' OR length(trim(COALESCE(failure_rationale,''))) >= 8);
),
  ADD CONSTRAINT scientific_workflow_steps_failure_rationale_check
  CHECK (status <> 'failed' OR length(trim(COALESCE(failure_rationale,''))) >= 8);

CREATE TABLE public.scientific_workflow_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  workflow_instance_id uuid NOT NULL,
  fact_key text NOT NULL CHECK (fact_key ~ '^[a-z][a-z0-9_.-]{1,127}$'),
  value boolean NOT NULL,
  rationale text NOT NULL CHECK (length(trim(rationale)) BETWEEN 3 AND 2000),
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_refs) = 'array'),
  recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workflow_instance_id, fact_key),
  UNIQUE (id, organisation_id, workflow_instance_id),
  FOREIGN KEY (workflow_instance_id, organisation_id)
    REFERENCES public.scientific_workflow_instances(id, organisation_id) ON DELETE CASCADE
);
CREATE INDEX scientific_workflow_facts_instance_key_idx
  ON public.scientific_workflow_facts(organisation_id, workflow_instance_id, fact_key);
ALTER TABLE public.scientific_workflow_facts ENABLE ROW LEVEL SECURITY;
CREATE POLICY scientific_workflow_facts_member_read
  ON public.scientific_workflow_facts FOR SELECT TO authenticated
  USING (private.is_org_member(organisation_id));
CREATE POLICY scientific_workflow_facts_researcher_insert
  ON public.scientific_workflow_facts FOR INSERT TO authenticated
  WITH CHECK (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher']));
CREATE POLICY scientific_workflow_facts_researcher_update
  ON public.scientific_workflow_facts FOR UPDATE TO authenticated
  USING (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher']))
  WITH CHECK (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher']));

-- Workflow events are read-only to clients. Narrow private-schema trigger
-- functions below are the only authenticated-user path for appending history.
ALTER TABLE public.scientific_workflow_events
  DROP CONSTRAINT scientific_workflow_events_event_type_check,
  DROP CONSTRAINT scientific_workflow_events_check,
  ADD CONSTRAINT scientific_workflow_events_event_type_check CHECK (event_type IN (
    'workflow_started','step_created','step_unblocked','step_blocked',
    'step_started','step_queued','step_running','step_completed','step_failed',
    'step_waived','step_marked_not_applicable','inputs_attached','outputs_attached',
    'engine_job_linked','fact_recorded','review_requested','review_completed',
    'workflow_blocked','workflow_activated','workflow_failed','workflow_completed','workflow_cancelled'
  )),
  ADD CONSTRAINT scientific_workflow_events_check CHECK (
    workflow_step_id IS NOT NULL OR event_type IN (
      'workflow_started','workflow_blocked','workflow_activated','workflow_failed','workflow_completed','workflow_cancelled','fact_recorded'
    )
  );

-- Remove broad legacy grants and restore only the operations used by the
-- workflow application. RLS remains the row-level authorisation boundary.
REVOKE ALL PRIVILEGES ON public.scientific_workflow_templates FROM PUBLIC, anon;
GRANT SELECT ON public.scientific_workflow_templates TO authenticated;

REVOKE ALL PRIVILEGES ON public.scientific_workflow_instances FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.scientific_workflow_instances TO authenticated;
DROP POLICY IF EXISTS scientific_workflow_instances_researcher_update ON public.scientific_workflow_instances;
DROP POLICY IF EXISTS scientific_workflow_instances_admin_delete ON public.scientific_workflow_instances;

REVOKE ALL PRIVILEGES ON public.scientific_workflow_steps FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON public.scientific_workflow_steps TO authenticated;
DROP POLICY IF EXISTS scientific_workflow_steps_researcher_insert ON public.scientific_workflow_steps;
DROP POLICY IF EXISTS scientific_workflow_steps_admin_delete ON public.scientific_workflow_steps;
DROP POLICY IF EXISTS scientific_workflow_steps_researcher_update ON public.scientific_workflow_steps;
CREATE POLICY scientific_workflow_steps_authorised_update
  ON public.scientific_workflow_steps FOR UPDATE TO authenticated
  USING (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']))
  WITH CHECK (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']));

REVOKE ALL PRIVILEGES ON public.scientific_workflow_events FROM PUBLIC, anon;
GRANT SELECT ON public.scientific_workflow_events TO authenticated;

REVOKE ALL PRIVILEGES ON public.scientific_workflow_facts FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.scientific_workflow_facts TO authenticated;

-- ---------------------------------------------------------------------------
-- Definition validation and template integrity
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.scientific_workflow_definition_is_valid(p_definition jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_total integer;
  v_distinct integer;
BEGIN
  IF jsonb_typeof(p_definition) <> 'object'
     OR p_definition->>'schemaVersion' <> '1'
     OR jsonb_typeof(p_definition->'steps') <> 'array' THEN
    RETURN false;
  END IF;

  SELECT count(*), count(DISTINCT step->>'key')
    INTO v_total, v_distinct
  FROM jsonb_array_elements(p_definition->'steps') AS item(step);
  IF v_total = 0 OR v_total <> v_distinct THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_definition->'steps') AS item(step)
    WHERE COALESCE(step->>'key','') !~ '^[a-z][a-z0-9_]{1,63}$'
       OR length(trim(COALESCE(step->>'title',''))) = 0
       OR length(trim(COALESCE(step->>'discipline',''))) = 0
       OR COALESCE(step->>'stepType','') NOT IN ('research','computation','experiment','review','decision','external_analysis')
       OR (step ? 'dependsOn' AND jsonb_typeof(step->'dependsOn') <> 'array')
       OR (step ? 'requires' AND jsonb_typeof(step->'requires') <> 'array')
       OR (step ? 'optionalWhen' AND jsonb_typeof(step->'optionalWhen') <> 'string')
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_definition->'steps') AS item(step)
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(step->'dependsOn','[]'::jsonb)) AS dep(value)
    WHERE jsonb_typeof(dep.value) <> 'string'
       OR NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(p_definition->'steps') AS candidate(value)
         WHERE candidate.value->>'key' = dep.value #>> '{}'
       )
       OR dep.value #>> '{}' = step->>'key'
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_definition->'steps') AS item(step)
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(step->'requires','[]'::jsonb)) AS req(value)
    WHERE jsonb_typeof(req.value) <> 'string'
       OR COALESCE(req.value #>> '{}','') !~ '^[a-z][a-z0-9_.-]{1,127}$'
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    WITH RECURSIVE step_defs AS (
      SELECT value->>'key' AS step_key, value->'dependsOn' AS deps
      FROM jsonb_array_elements(p_definition->'steps')
    ),
    edges AS (
      SELECT s.step_key, dep.value AS dependency
      FROM step_defs s
      CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(s.deps,'[]'::jsonb)) AS dep(value)
    ),
    walk AS (
      SELECT e.step_key AS start_key, e.dependency AS current_key,
             ARRAY[e.step_key,e.dependency]::text[] AS path,
             e.step_key = e.dependency AS has_cycle
      FROM edges e
      UNION ALL
      SELECT w.start_key, e.dependency, w.path || e.dependency,
             e.dependency = ANY(w.path)
      FROM walk w
      JOIN edges e ON e.step_key = w.current_key
      WHERE NOT w.has_cycle
    )
    SELECT 1 FROM walk WHERE has_cycle
  ) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION private.validate_scientific_workflow_template_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.scientific_workflow_definition_is_valid(NEW.definition) THEN
    RAISE EXCEPTION 'Workflow template definition is invalid';
  END IF;
  IF NEW.definition_sha256 <> encode(
    extensions.digest(convert_to(NEW.definition::text, 'UTF8'), 'sha256'), 'hex'
  ) THEN
    RAISE EXCEPTION 'Workflow template definition checksum does not match its definition';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.scientific_workflow_definition_is_valid(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.validate_scientific_workflow_template_insert() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER scientific_workflow_templates_validate_insert
  BEFORE INSERT ON public.scientific_workflow_templates
  FOR EACH ROW EXECUTE FUNCTION private.validate_scientific_workflow_template_insert();

-- ---------------------------------------------------------------------------
-- Instance creation: exact published template snapshot -> complete step set
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_instance_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_template public.scientific_workflow_templates%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    NEW.organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to start a workflow in this organisation';
  END IF;

  IF NEW.started_by IS NOT NULL AND NEW.started_by <> auth.uid() THEN
    RAISE EXCEPTION 'Workflow starter must be the authenticated user';
  END IF;

  SELECT * INTO v_template
  FROM public.scientific_workflow_templates
  WHERE id = NEW.template_id
    AND workflow_key = NEW.template_key
    AND version = NEW.template_version
    AND status = 'published';

  IF NOT FOUND OR NEW.definition_snapshot IS DISTINCT FROM v_template.definition THEN
    RAISE EXCEPTION 'Workflow instance must pin the exact definition of a published template version';
  END IF;

  IF NOT private.scientific_workflow_definition_is_valid(NEW.definition_snapshot) THEN
    RAISE EXCEPTION 'Workflow definition snapshot is invalid';
  END IF;

  IF v_template.definition_sha256 <> encode(
    extensions.digest(convert_to(NEW.definition_snapshot::text, 'UTF8'), 'sha256'), 'hex'
  ) THEN
    RAISE EXCEPTION 'Workflow definition checksum verification failed';
  END IF;

  NEW.started_by := auth.uid();
  NEW.started_at := now();
  NEW.status := 'active';
  NEW.completed_at := NULL;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.create_scientific_workflow_steps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_step jsonb;
  v_depends text[];
  v_required text[];
  v_optional text;
  v_status text;
  v_reasons jsonb;
  v_step_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    NEW.organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN
    RAISE EXCEPTION 'Workflow creation requires an authorised organisation member';
  END IF;

  FOR v_step IN
    SELECT value FROM jsonb_array_elements(NEW.definition_snapshot->'steps') AS items(value)
  LOOP
    SELECT COALESCE(array_agg(value), ARRAY[]::text[]) INTO v_depends
    FROM jsonb_array_elements_text(COALESCE(v_step->'dependsOn','[]'::jsonb)) AS dep_items(value);

    SELECT COALESCE(array_agg(value), ARRAY[]::text[]) INTO v_required
    FROM jsonb_array_elements_text(COALESCE(v_step->'requires','[]'::jsonb)) AS dep_items(value);

    v_optional := v_step->>'optionalWhen';
    v_status := CASE
      WHEN v_optional IS NOT NULL OR cardinality(v_depends) > 0 OR cardinality(v_required) > 0 THEN 'blocked'
      ELSE 'available'
    END;

    SELECT COALESCE(jsonb_agg(reason), '[]'::jsonb) INTO v_reasons
    FROM (
      SELECT 'Complete prerequisite step: ' || dependency AS reason
      FROM unnest(v_depends) AS deps(dependency)
      UNION ALL
      SELECT 'Required input has not been established: ' || requirement AS reason
      FROM unnest(v_required) AS reqs(requirement)
      UNION ALL
      SELECT 'Applicability has not been established: ' || v_optional AS reason
      WHERE v_optional IS NOT NULL
    ) AS reasons;

    INSERT INTO public.scientific_workflow_steps (
      organisation_id, workflow_instance_id, step_key, title, discipline, step_type,
      definition_snapshot, status, prerequisite_snapshot, blocked_reasons,
      depends_on, required_facts, optional_when
    ) VALUES (
      NEW.organisation_id, NEW.id, v_step->>'key', v_step->>'title',
      v_step->>'discipline', v_step->>'stepType', v_step, v_status,
      jsonb_build_object('dependsOn',to_jsonb(v_depends),'requires',to_jsonb(v_required),'optionalWhen',v_optional),
      CASE WHEN v_status='blocked' THEN v_reasons ELSE '[]'::jsonb END,
      v_depends, v_required, v_optional
    ) RETURNING id INTO v_step_id;

    INSERT INTO public.scientific_workflow_events (
      organisation_id, workflow_instance_id, workflow_step_id, event_type, to_status,
      details, actor_id
    ) VALUES (
      NEW.organisation_id, NEW.id, v_step_id, 'step_created', v_status,
      jsonb_build_object('stepKey',v_step->>'key','stepType',v_step->>'stepType'),
      auth.uid()
    );
  END LOOP;

  INSERT INTO public.scientific_workflow_events (
    organisation_id, workflow_instance_id, event_type, to_status, details, actor_id
  ) VALUES (
    NEW.organisation_id, NEW.id, 'workflow_started', NEW.status,
    jsonb_build_object('templateKey',NEW.template_key,'templateVersion',NEW.template_version),
    auth.uid()
  );

  PERFORM private.recompute_scientific_workflow_readiness(NEW.organisation_id,NEW.id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_instance_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.create_scientific_workflow_steps() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scientific_workflow_instances_guard_insert
  BEFORE INSERT ON public.scientific_workflow_instances
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_instance_insert();
CREATE TRIGGER scientific_workflow_instances_create_steps
  AFTER INSERT ON public.scientific_workflow_instances
  FOR EACH ROW EXECUTE FUNCTION private.create_scientific_workflow_steps();

-- ---------------------------------------------------------------------------
-- Persisted fact guard and deterministic readiness recomputation
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_fact()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    NEW.organisation_id, ARRAY['owner','admin','principal_investigator','researcher']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to record workflow facts';
  END IF;
  IF TG_OP = 'UPDATE' AND (
    NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organisation_id IS DISTINCT FROM OLD.organisation_id
    OR NEW.workflow_instance_id IS DISTINCT FROM OLD.workflow_instance_id
    OR NEW.fact_key IS DISTINCT FROM OLD.fact_key
  ) THEN
    RAISE EXCEPTION 'Workflow fact identity and scope are immutable';
  END IF;
  NEW.recorded_by := auth.uid();
  NEW.recorded_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.recompute_scientific_workflow_readiness(
  p_organisation_id uuid,
  p_workflow_instance_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_step record;
  v_optional boolean;
  v_status text;
  v_reasons jsonb;
  v_all_terminal boolean;
  v_any_review boolean;
  v_any_failed boolean;
  v_all_blocked boolean;
  v_instance_status text;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    p_organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to recalculate workflow readiness';
  END IF;

  FOR v_step IN
    SELECT * FROM public.scientific_workflow_steps
    WHERE organisation_id = p_organisation_id
      AND workflow_instance_id = p_workflow_instance_id
      AND status IN ('blocked','available','not_applicable')
    ORDER BY created_at, step_key
  LOOP
    v_optional := NULL;
    IF v_step.optional_when IS NOT NULL THEN
      SELECT value INTO v_optional
      FROM public.scientific_workflow_facts
      WHERE organisation_id = p_organisation_id
        AND workflow_instance_id = p_workflow_instance_id
        AND fact_key = v_step.optional_when;
    END IF;

    IF v_step.optional_when IS NOT NULL AND v_optional IS FALSE THEN
      v_status := 'not_applicable';
      v_reasons := '[]'::jsonb;
    ELSIF v_step.optional_when IS NOT NULL AND v_optional IS DISTINCT FROM TRUE THEN
      v_status := 'blocked';
      v_reasons := jsonb_build_array(
        'Applicability has not been established: ' || v_step.optional_when || '.'
      );
    ELSE
      SELECT COALESCE(jsonb_agg(reason), '[]'::jsonb) INTO v_reasons
      FROM (
        SELECT 'Complete prerequisite step: ' || dependency AS reason
        FROM unnest(v_step.depends_on) AS deps(dependency)
        LEFT JOIN public.scientific_workflow_steps prerequisite
          ON prerequisite.organisation_id = p_organisation_id
         AND prerequisite.workflow_instance_id = p_workflow_instance_id
         AND prerequisite.step_key = deps.dependency
        WHERE prerequisite.id IS NULL
           OR prerequisite.status NOT IN ('completed','waived','not_applicable')
        UNION ALL
        SELECT CASE
          WHEN fact.value IS FALSE THEN 'Required input is confirmed absent: ' || required_fact || '.'
          ELSE 'Required input has not been established: ' || required_fact || '.'
        END AS reason
        FROM unnest(v_step.required_facts) AS reqs(required_fact)
        LEFT JOIN public.scientific_workflow_facts fact
          ON fact.organisation_id = p_organisation_id
         AND fact.workflow_instance_id = p_workflow_instance_id
         AND fact.fact_key = reqs.required_fact
        WHERE fact.id IS NULL OR fact.value IS NOT TRUE
      ) AS blocked;

      v_status := CASE WHEN jsonb_array_length(v_reasons) > 0 THEN 'blocked' ELSE 'available' END;
    END IF;

    IF v_status IS DISTINCT FROM v_step.status
       OR v_reasons IS DISTINCT FROM v_step.blocked_reasons THEN
      UPDATE public.scientific_workflow_steps
      SET status = v_status, blocked_reasons = v_reasons
      WHERE id = v_step.id AND organisation_id = p_organisation_id;
    END IF;
  END LOOP;

  SELECT
    COALESCE(bool_and(status IN ('completed','waived','not_applicable')),false),
    COALESCE(bool_or(status='review_required'),false),
    COALESCE(bool_or(status='failed'),false),
    COALESCE(bool_and(status IN ('blocked','failed','not_applicable')),false)
  INTO v_all_terminal,v_any_review,v_any_failed,v_all_blocked
  FROM public.scientific_workflow_steps
  WHERE organisation_id=p_organisation_id AND workflow_instance_id=p_workflow_instance_id;

  v_instance_status := CASE
    WHEN v_all_terminal THEN 'completed'
    WHEN v_any_review THEN 'review_required'
    WHEN v_all_blocked AND v_any_failed THEN 'failed'
    WHEN v_all_blocked THEN 'blocked'
    ELSE 'active'
  END;

  UPDATE public.scientific_workflow_instances
  SET status = v_instance_status,
      completed_at = CASE WHEN v_instance_status='completed' THEN COALESCE(completed_at,now()) ELSE NULL END
  WHERE id=p_workflow_instance_id AND organisation_id=p_organisation_id
    AND status NOT IN ('cancelled','archived')
    AND (status IS DISTINCT FROM v_instance_status
      OR (v_instance_status='completed' AND completed_at IS NULL)
      OR (v_instance_status<>'completed' AND completed_at IS NOT NULL));
END;
$$;

CREATE OR REPLACE FUNCTION private.capture_scientific_workflow_fact_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.scientific_workflow_events (
    organisation_id, workflow_instance_id, event_type, details, actor_id
  ) VALUES (
    NEW.organisation_id, NEW.workflow_instance_id, 'fact_recorded',
    jsonb_build_object(
      'factKey',NEW.fact_key,'value',NEW.value,'rationale',NEW.rationale,
      'evidenceRefs',NEW.evidence_refs,'previousValue',
      CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD.value) ELSE 'null'::jsonb END,
      'previousRationale',CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD.rationale) ELSE 'null'::jsonb END,
      'previousEvidenceRefs',CASE WHEN TG_OP='UPDATE' THEN OLD.evidence_refs ELSE '[]'::jsonb END
    ),
    auth.uid()
  );

  PERFORM private.recompute_scientific_workflow_readiness(
    NEW.organisation_id, NEW.workflow_instance_id
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_fact() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.recompute_scientific_workflow_readiness(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_scientific_workflow_fact_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scientific_workflow_facts_guard
  BEFORE INSERT OR UPDATE ON public.scientific_workflow_facts
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_fact();
CREATE TRIGGER scientific_workflow_facts_capture_event
  AFTER INSERT OR UPDATE ON public.scientific_workflow_facts
  FOR EACH ROW EXECUTE FUNCTION private.capture_scientific_workflow_fact_event();

-- ---------------------------------------------------------------------------
-- Guarded step transitions and append-only transition events
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_step_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_allowed boolean := false;
BEGIN
  IF ROW(
    NEW.organisation_id,NEW.workflow_instance_id,NEW.step_key,NEW.title,
    NEW.discipline,NEW.step_type,NEW.definition_snapshot,NEW.depends_on,
    NEW.required_facts,NEW.optional_when,NEW.prerequisite_snapshot,NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.organisation_id,OLD.workflow_instance_id,OLD.step_key,OLD.title,
    OLD.discipline,OLD.step_type,OLD.definition_snapshot,OLD.depends_on,
    OLD.required_facts,OLD.optional_when,OLD.prerequisite_snapshot,OLD.created_at
  ) THEN
    RAISE EXCEPTION 'Workflow step identity and definition snapshot are immutable';
  END IF;

  IF auth.uid() IS NULL OR NOT private.is_org_member(NEW.organisation_id) THEN
    RAISE EXCEPTION 'You are not authorised to update this workflow step';
  END IF;

  IF NEW.blocked_reasons IS DISTINCT FROM OLD.blocked_reasons AND pg_trigger_depth() <= 1 THEN
    RAISE EXCEPTION 'Workflow blocked reasons are system-managed';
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
    NEW.completed_by IS DISTINCT FROM OLD.completed_by
    OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
    OR NEW.started_at IS DISTINCT FROM OLD.started_at
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  ) THEN
    RAISE EXCEPTION 'Workflow step lifecycle timestamps and actors are system-managed';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- blocked/available/not_applicable are calculated states. They may only be
    -- changed by the nested readiness-recomputation trigger.
    IF pg_trigger_depth() > 1 AND NEW.status IN ('blocked','available','not_applicable') THEN
      RETURN NEW;
    END IF;
    IF NEW.status IN ('blocked','available','not_applicable') THEN
      RAISE EXCEPTION 'Workflow readiness states are calculated from dependencies and facts';
    END IF;

    CASE OLD.status
      WHEN 'available' THEN v_allowed := NEW.status IN ('in_progress','queued','waived');
      WHEN 'in_progress' THEN v_allowed := NEW.status IN ('queued','running','review_required','completed','failed','waived');
      WHEN 'queued' THEN v_allowed := NEW.status IN ('running','failed');
      WHEN 'running' THEN v_allowed := NEW.status IN ('review_required','completed','failed');
      WHEN 'review_required' THEN v_allowed := NEW.status IN ('completed','failed','in_progress');
      WHEN 'failed' THEN v_allowed := NEW.status IN ('in_progress','waived');
      WHEN 'blocked' THEN v_allowed := NEW.status = 'waived';
      ELSE v_allowed := false;
    END CASE;
    IF NOT v_allowed THEN
      RAISE EXCEPTION 'Invalid workflow step transition: % -> %', OLD.status, NEW.status;
    END IF;

    IF NEW.status = 'waived' THEN
      IF length(trim(COALESCE(NEW.waiver_rationale,''))) < 8 THEN
        RAISE EXCEPTION 'A waiver requires a documented rationale of at least 8 characters';
      END IF;
      IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator']) THEN
        RAISE EXCEPTION 'Only an organisation owner, administrator or principal investigator may waive a step';
      END IF;
    ELSE
      IF NEW.step_type='review' THEN
        IF NOT private.has_org_role(NEW.organisation_id,ARRAY['owner','admin','principal_investigator','reviewer']) THEN
          RAISE EXCEPTION 'Only a reviewer or programme lead may work on a review step';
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
        SELECT 1 FROM public.scientific_workflow_facts
        WHERE organisation_id=NEW.organisation_id
          AND workflow_instance_id=NEW.workflow_instance_id
          AND fact_key=NEW.optional_when AND value IS TRUE
      ) THEN
        RAISE EXCEPTION 'This optional workflow step has not been established as applicable';
      END IF;
      IF EXISTS (
        SELECT 1
        FROM unnest(NEW.depends_on) AS deps(dependency)
        LEFT JOIN public.scientific_workflow_steps prerequisite
          ON prerequisite.organisation_id=NEW.organisation_id
         AND prerequisite.workflow_instance_id=NEW.workflow_instance_id
         AND prerequisite.step_key=deps.dependency
        WHERE prerequisite.id IS NULL
           OR prerequisite.status NOT IN ('completed','waived','not_applicable')
      ) THEN
        RAISE EXCEPTION 'Workflow prerequisites are not complete';
      END IF;
      IF EXISTS (
        SELECT 1 FROM unnest(NEW.required_facts) AS reqs(required_fact)
        LEFT JOIN public.scientific_workflow_facts fact
          ON fact.organisation_id=NEW.organisation_id
         AND fact.workflow_instance_id=NEW.workflow_instance_id
         AND fact.fact_key=reqs.required_fact
        WHERE fact.id IS NULL OR fact.value IS NOT TRUE
      ) THEN
        RAISE EXCEPTION 'Required workflow facts have not been established as true';
      END IF;
    END IF;

    IF NEW.status='completed' THEN
      IF jsonb_array_length(NEW.output_refs)=0 THEN
        RAISE EXCEPTION 'A workflow step cannot be completed without at least one recorded output reference';
      END IF;
      NEW.completed_by := auth.uid();
      NEW.completed_at := now();
    ELSE
      NEW.completed_by := NULL;
      NEW.completed_at := NULL;
    END IF;

    IF NEW.status='failed' THEN
      IF length(trim(COALESCE(NEW.failure_rationale,''))) < 8 THEN
        RAISE EXCEPTION 'A failed workflow step requires a documented failure rationale of at least 8 characters';
      END IF;
    ELSE
      NEW.failure_rationale := NULL;
    END IF;

    IF NEW.status IN ('in_progress','queued','running') THEN
      NEW.started_at := COALESCE(OLD.started_at,now());
    ELSE
      NEW.started_at := OLD.started_at;
    END IF;
    IF NEW.status <> 'waived' THEN NEW.waiver_rationale := NULL; END IF;
  END IF;

  IF NEW.input_refs IS DISTINCT FROM OLD.input_refs
     OR NEW.output_refs IS DISTINCT FROM OLD.output_refs
     OR NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN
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

CREATE OR REPLACE FUNCTION private.capture_scientific_workflow_step_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_type text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_event_type := CASE NEW.status
      WHEN 'available' THEN 'step_unblocked'
      WHEN 'blocked' THEN 'step_blocked'
      WHEN 'not_applicable' THEN 'step_marked_not_applicable'
      WHEN 'in_progress' THEN 'step_started'
      WHEN 'queued' THEN 'step_queued'
      WHEN 'running' THEN 'step_running'
      WHEN 'review_required' THEN 'review_requested'
      WHEN 'completed' THEN CASE WHEN NEW.step_type='review' THEN 'review_completed' ELSE 'step_completed' END
      WHEN 'failed' THEN 'step_failed'
      WHEN 'waived' THEN 'step_waived'
      ELSE NULL
    END;

    IF v_event_type IS NOT NULL THEN
      INSERT INTO public.scientific_workflow_events (
        organisation_id,workflow_instance_id,workflow_step_id,event_type,
        from_status,to_status,details,actor_id
      ) VALUES (
        NEW.organisation_id,NEW.workflow_instance_id,NEW.id,v_event_type,
        OLD.status,NEW.status,
        jsonb_build_object(
          'stepKey',NEW.step_key,'waiverRationale',NEW.waiver_rationale,
          'failureRationale',NEW.failure_rationale,'outputRefs',NEW.output_refs
        ),
        auth.uid()
      );
    END IF;
  END IF;

  IF NEW.input_refs IS DISTINCT FROM OLD.input_refs THEN
    INSERT INTO public.scientific_workflow_events (
      organisation_id,workflow_instance_id,workflow_step_id,event_type,details,actor_id
    ) VALUES (
      NEW.organisation_id,NEW.workflow_instance_id,NEW.id,'inputs_attached',
      jsonb_build_object('stepKey',NEW.step_key,'inputRefs',NEW.input_refs),auth.uid()
    );
  END IF;

  IF NEW.output_refs IS DISTINCT FROM OLD.output_refs THEN
    INSERT INTO public.scientific_workflow_events (
      organisation_id,workflow_instance_id,workflow_step_id,event_type,details,actor_id
    ) VALUES (
      NEW.organisation_id,NEW.workflow_instance_id,NEW.id,'outputs_attached',
      jsonb_build_object('stepKey',NEW.step_key,'outputRefs',NEW.output_refs),auth.uid()
    );
  END IF;

  IF NEW.engine_job_id IS DISTINCT FROM OLD.engine_job_id THEN
    INSERT INTO public.scientific_workflow_events (
      organisation_id,workflow_instance_id,workflow_step_id,event_type,details,actor_id
    ) VALUES (
      NEW.organisation_id,NEW.workflow_instance_id,NEW.id,'engine_job_linked',
      jsonb_build_object('stepKey',NEW.step_key,'engineJobId',NEW.engine_job_id),auth.uid()
    );
  END IF;

  IF pg_trigger_depth() = 1 AND NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM private.recompute_scientific_workflow_readiness(
      NEW.organisation_id,NEW.workflow_instance_id
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.capture_scientific_workflow_instance_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_type text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_event_type := CASE NEW.status
      WHEN 'blocked' THEN 'workflow_blocked'
      WHEN 'active' THEN CASE WHEN OLD.status='blocked' THEN 'workflow_activated' ELSE NULL END
      WHEN 'failed' THEN 'workflow_failed'
      WHEN 'completed' THEN 'workflow_completed'
      WHEN 'cancelled' THEN 'workflow_cancelled'
      ELSE NULL
    END;
    IF v_event_type IS NOT NULL THEN
      INSERT INTO public.scientific_workflow_events (
        organisation_id,workflow_instance_id,event_type,from_status,to_status,details,actor_id
      ) VALUES (
        NEW.organisation_id,NEW.id,v_event_type,OLD.status,NEW.status,
        jsonb_build_object('templateKey',NEW.template_key,'templateVersion',NEW.template_version),
        auth.uid()
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_step_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_scientific_workflow_step_event() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_scientific_workflow_instance_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scientific_workflow_steps_guard_update
  BEFORE UPDATE ON public.scientific_workflow_steps
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_step_update();
CREATE TRIGGER scientific_workflow_steps_capture_event
  AFTER UPDATE ON public.scientific_workflow_steps
  FOR EACH ROW EXECUTE FUNCTION private.capture_scientific_workflow_step_event();
CREATE TRIGGER scientific_workflow_instances_capture_event
  AFTER UPDATE ON public.scientific_workflow_instances
  FOR EACH ROW EXECUTE FUNCTION private.capture_scientific_workflow_instance_event();

-- ---------------------------------------------------------------------------
-- Publish the first complete set of reusable research workflow templates.
-- Templates are scaffolds: they express prerequisites and evidence gates, not
-- automatic scientific conclusions or a claim that an engine has executed.
-- ---------------------------------------------------------------------------

WITH templates(workflow_key,discipline,title,objective,description,definition) AS (
  VALUES
  (
    'biological_target_assessment','biological_intelligence',
    'Biological target assessment',
    'Assess a disease-relevant biological target using traceable organism, sequence, structure and target evidence.',
    'A reusable pathway for framing a target hypothesis, validating its biological context and documenting evidence limitations.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"frame_research_question","title":"Frame the research question","discipline":"biological_intelligence","stepType":"research","requires":["research_question.approved"]},
        {"key":"establish_organism_context","title":"Establish organism and disease context","discipline":"biological_intelligence","stepType":"research","dependsOn":["frame_research_question"],"requires":["organism.identified","disease_context.documented"]},
        {"key":"register_target_hypothesis","title":"Register the target hypothesis","discipline":"biological_intelligence","stepType":"research","dependsOn":["establish_organism_context"],"requires":["target.hypothesis_registered"]},
        {"key":"validate_target_sequence","title":"Validate target sequence and provenance","discipline":"biological_intelligence","stepType":"computation","dependsOn":["register_target_hypothesis"],"requires":["sequence.available","sequence.source_verified","sequence.validated"]},
        {"key":"assess_target_structure","title":"Assess target structure","discipline":"structural_bioinformatics","stepType":"computation","dependsOn":["validate_target_sequence"],"optionalWhen":"structure.analysis_requested","requires":["structure.available","structure.source_verified"]},
        {"key":"review_target_evidence","title":"Review target evidence and uncertainty","discipline":"biological_intelligence","stepType":"review","dependsOn":["validate_target_sequence","assess_target_structure"],"requires":["target.evidence_reviewed","target.limitations_recorded"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'vaccine_antigen_immunoinformatics','vaccine_research',
    'Vaccine antigen and immunoinformatics assessment',
    'Assess an antigen hypothesis through sequence validation, epitope prediction, population context and scientific review.',
    'A vaccine research pathway that keeps computational predictions distinct from experimentally demonstrated immunogenicity.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"define_vaccine_research_scope","title":"Define pathogen and vaccine research scope","discipline":"vaccine_research","stepType":"research","requires":["research_question.approved","pathogen.context_defined"]},
        {"key":"register_antigen_hypothesis","title":"Register antigen hypothesis","discipline":"vaccine_research","stepType":"research","dependsOn":["define_vaccine_research_scope"],"requires":["antigen.hypothesis_registered"]},
        {"key":"validate_antigen_sequence","title":"Validate antigen sequence and provenance","discipline":"biological_intelligence","stepType":"computation","dependsOn":["register_antigen_hypothesis"],"requires":["antigen.sequence_available","sequence.validated","sequence.source_verified"]},
        {"key":"run_mhc_predictions","title":"Run MHC binding predictions","discipline":"immunoinformatics","stepType":"computation","dependsOn":["validate_antigen_sequence"],"requires":["hla.alleles_selected","prediction.method_selected"]},
        {"key":"review_epitope_evidence","title":"Review epitope evidence and liabilities","discipline":"immunoinformatics","stepType":"review","dependsOn":["run_mhc_predictions"],"requires":["epitopes.reviewed","prediction.limitations_recorded"]},
        {"key":"estimate_population_coverage","title":"Estimate population coverage","discipline":"immunoinformatics","stepType":"computation","dependsOn":["review_epitope_evidence"],"optionalWhen":"population.coverage_requested","requires":["population.hla_frequency_dataset_available"]},
        {"key":"review_antigen_construct","title":"Review antigen construct and experimental follow-up","discipline":"vaccine_research","stepType":"decision","dependsOn":["review_epitope_evidence","estimate_population_coverage"],"requires":["construct.design_reviewed","experimental.follow_up_defined"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'therapeutic_molecular_discovery','therapeutic_discovery',
    'Therapeutic and molecular discovery',
    'Connect a target hypothesis to chemical identity, molecular analysis, optional structure-based modelling and candidate review.',
    'A small-molecule pathway with explicit chemical, structural and computational evidence gates.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"establish_target_mechanism","title":"Establish target and mechanism hypothesis","discipline":"therapeutic_discovery","stepType":"research","requires":["target.hypothesis_registered","target.mechanism_evidence_reviewed"]},
        {"key":"register_compound_set","title":"Register and qualify compound set","discipline":"cheminformatics","stepType":"research","dependsOn":["establish_target_mechanism"],"requires":["compound_set.registered","compound.identities_validated"]},
        {"key":"analyse_chemical_properties","title":"Analyse chemical identity and properties","discipline":"cheminformatics","stepType":"computation","dependsOn":["register_compound_set"],"requires":["chemical.standardisation_reviewed","chemical.descriptors_available"]},
        {"key":"prepare_target_structure","title":"Prepare target structure","discipline":"structural_bioinformatics","stepType":"computation","dependsOn":["establish_target_mechanism"],"optionalWhen":"structure.preparation_requested","requires":["target.structure_available","receptor.prepared"]},
        {"key":"perform_molecular_modelling","title":"Perform molecular modelling","discipline":"molecular_modelling","stepType":"computation","dependsOn":["analyse_chemical_properties","prepare_target_structure"],"optionalWhen":"molecular_modelling.requested","requires":["ligand.prepared","modelling.parameters_reviewed"]},
        {"key":"review_candidate_evidence","title":"Review candidate evidence and liabilities","discipline":"therapeutic_discovery","stepType":"decision","dependsOn":["analyse_chemical_properties","prepare_target_structure","perform_molecular_modelling"],"requires":["candidate.evidence_reviewed","candidate.liabilities_recorded","candidate.next_experiment_defined"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'diagnostic_assay_development','diagnostic_research',
    'Diagnostic assay development',
    'Define intended use, biomarker rationale, reference method, analytical validation plan and evidence review.',
    'A diagnostic development pathway that distinguishes analytical performance from clinical validity and clinical utility.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"define_intended_use","title":"Define intended use and population","discipline":"diagnostic_research","stepType":"research","requires":["diagnostic.intended_use_defined","population.defined","sample_type.defined"]},
        {"key":"assess_biomarker_evidence","title":"Assess biomarker rationale and evidence","discipline":"diagnostic_research","stepType":"research","dependsOn":["define_intended_use"],"requires":["biomarker.hypothesis_registered","biomarker.evidence_reviewed"]},
        {"key":"define_reference_method","title":"Define reference method","discipline":"diagnostic_research","stepType":"research","dependsOn":["assess_biomarker_evidence"],"requires":["reference_method.defined"]},
        {"key":"approve_analytical_validation_plan","title":"Approve analytical validation plan","discipline":"diagnostic_research","stepType":"review","dependsOn":["define_reference_method"],"requires":["analytical.validation_plan_approved","acceptance.criteria_defined"]},
        {"key":"execute_pilot_assay","title":"Execute pilot assay and capture raw data","discipline":"experimental_research","stepType":"experiment","dependsOn":["approve_analytical_validation_plan"],"requires":["assay.protocol_versioned","assay.controls_defined","assay.replicates_defined","assay.data_available"]},
        {"key":"review_analytical_performance","title":"Review analytical performance and limitations","discipline":"diagnostic_research","stepType":"review","dependsOn":["execute_pilot_assay"],"requires":["assay.qc_reviewed","analytical.performance_estimated","limitations.recorded"]}
      ]
    }
    $json$::jsonb
  ),
  (
    'experimental_validation','experimental_research',
    'Experimental validation',
    'Plan, execute and review an experiment with versioned protocols, controls, replicates, raw observations and limitations.',
    'A reusable experimental pathway that preserves negative findings, deviations and independent review.',
    $json$
    {
      "schemaVersion":1,
      "steps":[
        {"key":"define_hypothesis_endpoints","title":"Define hypothesis and measurable endpoints","discipline":"experimental_research","stepType":"research","requires":["hypothesis.registered","endpoints.defined"]},
        {"key":"version_experimental_protocol","title":"Version protocol, controls and replicates","discipline":"experimental_research","stepType":"research","dependsOn":["define_hypothesis_endpoints"],"requires":["protocol.versioned","controls.defined","replicates.defined","acceptance.criteria_defined"]},
        {"key":"qualify_samples_and_materials","title":"Qualify samples and materials","discipline":"experimental_research","stepType":"research","dependsOn":["version_experimental_protocol"],"requires":["samples.qualified","materials.qualified"]},
        {"key":"execute_experiment","title":"Execute experiment and capture raw observations","discipline":"experimental_research","stepType":"experiment","dependsOn":["qualify_samples_and_materials"],"requires":["experiment.performed","raw_data.captured","deviations.recorded"]},
        {"key":"perform_quality_review","title":"Perform data quality review","discipline":"experimental_research","stepType":"review","dependsOn":["execute_experiment"],"requires":["qc.reviewed","replicate.integrity_reviewed"]},
        {"key":"analyse_and_interpret_results","title":"Analyse results and record limitations","discipline":"experimental_research","stepType":"computation","dependsOn":["perform_quality_review"],"requires":["analysis.completed","limitations.recorded"]},
        {"key":"independent_experimental_review","title":"Complete independent scientific review","discipline":"experimental_research","stepType":"review","dependsOn":["analyse_and_interpret_results"],"requires":["reviewer.assigned","independent.review_completed"]}
      ]
    }
    $json$::jsonb
  )
)
INSERT INTO public.scientific_workflow_templates (
  workflow_key,version,discipline,title,objective,description,definition,
  definition_sha256,status,published_at
)
SELECT
  workflow_key,1,discipline,title,objective,description,definition,
  encode(extensions.digest(convert_to(definition::text,'UTF8'),'sha256'),'hex'),
  'published',now()
FROM templates
ON CONFLICT (workflow_key,version) DO NOTHING;

COMMENT ON TABLE public.scientific_workflow_facts IS
  'Explicit, organisation-scoped Boolean facts that satisfy or block workflow prerequisites. Unknown facts are absent; false is an explicit negative finding.';
COMMENT ON COLUMN public.scientific_workflow_steps.depends_on IS
  'Typed prerequisite step keys. A dependency is satisfied only by completed, waived or not_applicable status.';
COMMENT ON COLUMN public.scientific_workflow_steps.required_facts IS
  'Typed Boolean fact keys that must be explicitly true before a step can start.';
COMMENT ON COLUMN public.scientific_workflow_steps.optional_when IS
  'Optional branch applicability fact. True activates the step; false marks it not_applicable; unknown blocks it.';
),
  ADD CONSTRAINT scientific_workflow_steps_failure_rationale_check
  CHECK (status <> 'failed' OR length(trim(COALESCE(failure_rationale,''))) >= 8);
