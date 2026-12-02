-- 0046: converge workflow readiness across arbitrary dependency ordering
-- and enforce immutable published workflow template versions.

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
  v_changed boolean;
  v_pass integer := 0;
  v_step_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_org_role(
    p_organisation_id, ARRAY['owner','admin','principal_investigator','researcher','reviewer']
  ) THEN
    RAISE EXCEPTION 'You are not authorised to recalculate workflow readiness';
  END IF;

  SELECT count(*) INTO v_step_count
  FROM public.scientific_workflow_steps
  WHERE organisation_id=p_organisation_id
    AND workflow_instance_id=p_workflow_instance_id;

  -- Revisit the dependency graph until no readiness value changes. Template
  -- order and step-key sort order are not assumed to be topological.
  LOOP
    v_pass := v_pass + 1;
    IF v_pass > v_step_count + 1 THEN
      RAISE EXCEPTION 'Workflow readiness did not converge within the validated dependency graph';
    END IF;
    v_changed := false;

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
          SELECT 'Complete prerequisite step: ' || deps.dependency AS reason
          FROM unnest(v_step.depends_on) AS deps(dependency)
          LEFT JOIN public.scientific_workflow_steps prerequisite
            ON prerequisite.organisation_id = p_organisation_id
           AND prerequisite.workflow_instance_id = p_workflow_instance_id
           AND prerequisite.step_key = deps.dependency
          WHERE prerequisite.id IS NULL
             OR prerequisite.status NOT IN ('completed','waived','not_applicable')
          UNION ALL
          SELECT CASE
            WHEN fact.value IS FALSE THEN 'Required input is confirmed absent: ' || reqs.required_fact || '.'
            ELSE 'Required input has not been established: ' || reqs.required_fact || '.'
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
        v_changed := true;
      END IF;
    END LOOP;

    EXIT WHEN NOT v_changed;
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

CREATE OR REPLACE FUNCTION private.guard_scientific_workflow_template_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.status IN ('published','deprecated') THEN
      RAISE EXCEPTION 'Published workflow template versions cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status IN ('published','deprecated') THEN
    IF ROW(
      NEW.workflow_key,NEW.version,NEW.discipline,NEW.title,NEW.objective,
      NEW.description,NEW.definition,NEW.definition_sha256,NEW.published_at,NEW.created_at
    ) IS DISTINCT FROM ROW(
      OLD.workflow_key,OLD.version,OLD.discipline,OLD.title,OLD.objective,
      OLD.description,OLD.definition,OLD.definition_sha256,OLD.published_at,OLD.created_at
    ) THEN
      RAISE EXCEPTION 'Published workflow template definitions and metadata are immutable; publish a new version';
    END IF;

    IF OLD.status='deprecated' AND NEW.status <> 'deprecated' THEN
      RAISE EXCEPTION 'A deprecated workflow template version cannot be republished';
    END IF;
    IF OLD.status='published' AND NEW.status NOT IN ('published','deprecated') THEN
      RAISE EXCEPTION 'A published workflow template may only remain published or be deprecated';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_scientific_workflow_template_immutability() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS scientific_workflow_templates_validate_update ON public.scientific_workflow_templates;
CREATE TRIGGER scientific_workflow_templates_validate_update
  BEFORE UPDATE ON public.scientific_workflow_templates
  FOR EACH ROW EXECUTE FUNCTION private.validate_scientific_workflow_template_insert();

DROP TRIGGER IF EXISTS scientific_workflow_templates_immutable_guard ON public.scientific_workflow_templates;
CREATE TRIGGER scientific_workflow_templates_immutable_guard
  BEFORE UPDATE OR DELETE ON public.scientific_workflow_templates
  FOR EACH ROW EXECUTE FUNCTION private.guard_scientific_workflow_template_immutability();

COMMENT ON FUNCTION private.recompute_scientific_workflow_readiness(uuid,uuid) IS
  'Recalculates unstarted workflow readiness to a bounded fixed point so dependency order cannot leave stale downstream states.';
COMMENT ON FUNCTION private.guard_scientific_workflow_template_immutability() IS
  'Prevents published or deprecated workflow template versions from being edited or deleted; publish a new version instead.';
