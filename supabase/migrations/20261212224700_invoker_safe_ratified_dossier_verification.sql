-- Verify ratified dossier checks under caller RLS rather than SECURITY DEFINER.
CREATE OR REPLACE FUNCTION public.verify_ratified_candidate_dossier_snapshot(p_artifact_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  a public.research_artifacts%ROWTYPE;
  expected_hash text;
  actual_hash text;
BEGIN
  SELECT * INTO a
  FROM public.research_artifacts
  WHERE id=p_artifact_id AND research_category='ratified_dossier';
  IF NOT FOUND THEN RETURN false; END IF;

  IF auth.uid() IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.organisation_memberships m
    WHERE m.organisation_id=a.organisation_id AND m.user_id=auth.uid()
  ) THEN
    RAISE EXCEPTION 'Workspace membership required';
  END IF;
  IF auth.uid() IS NULL AND COALESCE(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'Authenticated member or service role required';
  END IF;

  expected_hash:=a.metadata->>'checksum_sha256';
  actual_hash:=encode(extensions.digest(
    convert_to((a.metadata-'checksum_sha256'-'stage_gate_decision_id'-'candidate_id')::text,'UTF8'),
    'sha256'
  ),'hex');
  RETURN expected_hash IS NOT NULL
    AND actual_hash=expected_hash
    AND a.checksum_sha256=expected_hash
    AND a.source_candidate_id IS NOT NULL
    AND (a.metadata->>'candidate_id')::uuid=a.source_candidate_id;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_ratified_candidate_dossier_snapshot(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.verify_ratified_candidate_dossier_snapshot(uuid) TO authenticated,service_role;

COMMENT ON FUNCTION public.verify_ratified_candidate_dossier_snapshot(uuid) IS
  'Verifies immutable dossier metadata using caller RLS; no SECURITY DEFINER privilege elevation.';
