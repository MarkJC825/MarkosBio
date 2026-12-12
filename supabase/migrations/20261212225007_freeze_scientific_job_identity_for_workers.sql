-- Freeze job identity and scientific inputs for every caller, including service_role.
-- The worker may only mutate execution lifecycle, progress, engine metadata and outputs.
DO $patch$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
BEGIN
  v_definition := pg_catalog.pg_get_functiondef(
    'private.guard_scientific_engine_job_update()'::regprocedure
  );
  v_old := $old$BEGIN
  IF auth.uid() IS NULL THEN$old$;
  v_new := $new$BEGIN
  IF ROW(
    NEW.organisation_id,NEW.programme_id,NEW.project_id,NEW.workflow_step_id,
    NEW.engine_key,NEW.input_snapshot,NEW.input_sha256,NEW.parameters,
    NEW.idempotency_key,NEW.created_by,NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.organisation_id,OLD.programme_id,OLD.project_id,OLD.workflow_step_id,
    OLD.engine_key,OLD.input_snapshot,OLD.input_sha256,OLD.parameters,
    OLD.idempotency_key,OLD.created_by,OLD.created_at
  ) THEN
    RAISE EXCEPTION 'Scientific job identity and submitted inputs are immutable';
  END IF;
  IF auth.uid() IS NULL THEN$new$;
  IF pg_catalog.strpos(v_definition,v_old)=0 THEN
    RAISE EXCEPTION 'Could not locate scientific job update guard insertion point';
  END IF;
  EXECUTE pg_catalog.replace(v_definition,v_old,v_new);
END;
$patch$;
