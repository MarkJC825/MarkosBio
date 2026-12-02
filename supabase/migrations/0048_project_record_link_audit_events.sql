-- 0048: append-only audit history for project-to-record relationship changes
CREATE TABLE IF NOT EXISTS public.research_project_record_link_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  link_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('linked','updated','unlinked')),
  record_type text NOT NULL,
  record_id uuid NOT NULL,
  workflow_step_id uuid,
  record_version_id uuid,
  relationship text NOT NULL,
  record_label text NOT NULL,
  rationale text,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  CONSTRAINT research_project_record_link_events_project_same_org_fk
    FOREIGN KEY (project_id,organisation_id) REFERENCES public.research_projects(id,organisation_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS research_project_record_link_events_project_time_idx
  ON public.research_project_record_link_events(organisation_id,project_id,occurred_at DESC);
CREATE INDEX IF NOT EXISTS research_project_record_link_events_record_idx
  ON public.research_project_record_link_events(organisation_id,record_type,record_id,occurred_at DESC);
ALTER TABLE public.research_project_record_link_events ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY research_project_record_link_events_member_read
    ON public.research_project_record_link_events FOR SELECT TO authenticated
    USING (private.is_org_member(organisation_id));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON public.research_project_record_link_events FROM anon,authenticated;
GRANT SELECT ON public.research_project_record_link_events TO authenticated;
CREATE OR REPLACE FUNCTION private.capture_research_project_record_link_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE r record; event_name text;
BEGIN
  IF TG_OP='DELETE' THEN r := OLD; event_name := 'unlinked';
  ELSIF TG_OP='UPDATE' THEN r := NEW; event_name := 'updated';
  ELSE r := NEW; event_name := 'linked';
  END IF;
  INSERT INTO public.research_project_record_link_events(
    organisation_id,project_id,link_id,event_type,record_type,record_id,
    workflow_step_id,record_version_id,relationship,record_label,rationale,
    actor_id,snapshot
  ) VALUES (
    r.organisation_id,r.project_id,r.id,event_name,r.record_type,r.record_id,
    r.workflow_step_id,r.record_version_id,r.relationship,r.record_label,r.rationale,
    COALESCE(auth.uid(),r.linked_by),
    jsonb_build_object(
      'record_type',r.record_type,'record_id',r.record_id,'record_label',r.record_label,
      'relationship',r.relationship,'workflow_step_id',r.workflow_step_id,
      'record_version_id',r.record_version_id,'rationale',r.rationale
    )
  );
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.capture_research_project_record_link_event() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS research_project_record_link_event_capture ON public.research_project_record_links;
CREATE TRIGGER research_project_record_link_event_capture
AFTER INSERT OR UPDATE OR DELETE ON public.research_project_record_links
FOR EACH ROW EXECUTE FUNCTION private.capture_research_project_record_link_event();
COMMENT ON TABLE public.research_project_record_link_events IS
  'Append-only audit of project scientific-record link creation, changes and removal. Source scientific records remain in their authoritative registers.';
