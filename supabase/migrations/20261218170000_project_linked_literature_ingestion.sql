-- Persist project-retrieved literature in the reusable library and retain project provenance.
-- Additive: existing project metadata and literature records remain intact.

CREATE TABLE IF NOT EXISTS public.research_project_literature_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  literature_source_id uuid NOT NULL,
  relevance text NOT NULL DEFAULT 'uncertain'
    CHECK (relevance IN ('direct','indirect','uncertain','not_relevant')),
  relevance_score numeric CHECK (relevance_score IS NULL OR relevance_score BETWEEN 0 AND 100),
  relevance_method text NOT NULL DEFAULT 'unassessed',
  relevance_reasons jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(relevance_reasons) = 'array'),
  search_context jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(search_context) = 'object'),
  linked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, literature_source_id),
  UNIQUE (id, organisation_id),
  FOREIGN KEY (project_id, organisation_id)
    REFERENCES public.research_projects(id, organisation_id) ON DELETE CASCADE,
  FOREIGN KEY (literature_source_id, organisation_id)
    REFERENCES public.literature_sources(id, organisation_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS research_project_literature_project_idx
  ON public.research_project_literature_sources(organisation_id, project_id, relevance);
CREATE INDEX IF NOT EXISTS research_project_literature_source_idx
  ON public.research_project_literature_sources(organisation_id, literature_source_id);

ALTER TABLE public.research_project_literature_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY research_project_literature_member_read
  ON public.research_project_literature_sources FOR SELECT TO authenticated
  USING (private.is_org_member(organisation_id));
CREATE POLICY research_project_literature_researcher_insert
  ON public.research_project_literature_sources FOR INSERT TO authenticated
  WITH CHECK (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher']));
CREATE POLICY research_project_literature_researcher_update
  ON public.research_project_literature_sources FOR UPDATE TO authenticated
  USING (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher']))
  WITH CHECK (private.has_org_role(organisation_id, ARRAY['owner','admin','principal_investigator','researcher']));
GRANT SELECT, INSERT, UPDATE ON public.research_project_literature_sources TO authenticated;

CREATE OR REPLACE FUNCTION public.set_research_project_literature_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.set_research_project_literature_updated_at() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER research_project_literature_updated_at
  BEFORE UPDATE ON public.research_project_literature_sources
  FOR EACH ROW EXECUTE FUNCTION public.set_research_project_literature_updated_at();

-- Backfill sources already retained in research-project metadata into the central library.
WITH source_rows AS (
  SELECT
    p.organisation_id, p.id AS project_id, p.created_by,
    item->>'title' AS title,
    NULLIF(item->>'authors','') AS authors,
    NULLIF(item->>'abstract','') AS abstract,
    NULLIF(item->>'doi','') AS doi,
    NULLIF(item->>'pmid','') AS pmid,
    NULLIF(item->>'url','') AS source_url,
    NULLIF(substring(COALESCE(item->>'year','') from '[0-9]{4}'),'')::integer AS publication_year,
    COALESCE(item->>'relevance','uncertain') AS relevance,
    NULLIF(item->>'relevanceScore','')::numeric AS relevance_score,
    COALESCE(item->>'relevanceMethod','unassessed') AS relevance_method,
    COALESCE(item->'relevanceReasons','[]'::jsonb) AS relevance_reasons,
    jsonb_build_object('provider',item->>'source','source_id',item->>'sourceId',
      'source_refs',COALESCE(item->'sourceRefs','[]'::jsonb),'retrieved_from_project_metadata',true) AS metadata
  FROM public.research_projects p
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(p.metadata->'evidence_sources','[]'::jsonb)) item
  WHERE jsonb_typeof(COALESCE(p.metadata->'evidence_sources','[]'::jsonb))='array'
    AND NULLIF(item->>'title','') IS NOT NULL
), inserted AS (
  INSERT INTO public.literature_sources (
    organisation_id,title,authors,publication_year,abstract,doi,pmid,source_url,
    source_classification,metadata,created_by
  )
  SELECT organisation_id,title,authors,publication_year,abstract,doi,pmid,source_url,
    'published_literature',metadata,created_by
  FROM source_rows
  ON CONFLICT DO NOTHING
  RETURNING id
)
INSERT INTO public.research_project_literature_sources (
  organisation_id,project_id,literature_source_id,relevance,relevance_score,
  relevance_method,relevance_reasons,search_context,linked_by
)
SELECT DISTINCT ON (s.project_id, l.id)
  s.organisation_id,s.project_id,l.id,s.relevance,s.relevance_score,
  s.relevance_method,s.relevance_reasons,
  COALESCE((SELECT p.metadata->'evidence_search_context' FROM public.research_projects p
    WHERE p.id=s.project_id AND p.organisation_id=s.organisation_id),'{}'::jsonb),
  s.created_by
FROM source_rows s
JOIN public.literature_sources l
  ON l.organisation_id=s.organisation_id
 AND ((s.doi IS NOT NULL AND lower(l.doi)=lower(s.doi))
   OR (s.doi IS NULL AND s.pmid IS NOT NULL AND l.pmid=s.pmid)
   OR (s.doi IS NULL AND s.pmid IS NULL AND l.source_url=s.source_url))
ORDER BY s.project_id,l.id
ON CONFLICT (project_id,literature_source_id) DO NOTHING;
