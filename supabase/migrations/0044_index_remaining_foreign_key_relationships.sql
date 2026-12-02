-- 0044: add covering indexes for remaining foreign-key relationships.
-- These indexes support parent-side UPDATE/DELETE checks and common tenant-scoped joins.
-- All indexes are non-partial so every non-null FK value is covered by the index.

CREATE INDEX IF NOT EXISTS idx_experiments_reviewed_by
  ON public.experiments (reviewed_by);

CREATE INDEX IF NOT EXISTS idx_research_artifact_links_created_by
  ON public.research_artifact_links (created_by);
CREATE INDEX IF NOT EXISTS idx_research_artifact_links_programme_org
  ON public.research_artifact_links (programme_id, organisation_id);
CREATE INDEX IF NOT EXISTS idx_research_artifact_links_source_artifact_org
  ON public.research_artifact_links (source_artifact_id, organisation_id);
CREATE INDEX IF NOT EXISTS idx_research_artifact_links_target_artifact_org
  ON public.research_artifact_links (target_artifact_id, organisation_id);

CREATE INDEX IF NOT EXISTS idx_research_artifacts_created_by
  ON public.research_artifacts (created_by);
CREATE INDEX IF NOT EXISTS idx_research_artifacts_programme_org
  ON public.research_artifacts (programme_id, organisation_id);

CREATE INDEX IF NOT EXISTS idx_research_projects_created_by
  ON public.research_projects (created_by);
CREATE INDEX IF NOT EXISTS idx_research_projects_disease_org
  ON public.research_projects (disease_investigation_id, organisation_id);
CREATE INDEX IF NOT EXISTS idx_research_projects_programme_org
  ON public.research_projects (programme_id, organisation_id);

CREATE INDEX IF NOT EXISTS idx_scientific_candidates_created_by
  ON public.scientific_candidates (created_by);
CREATE INDEX IF NOT EXISTS idx_scientific_candidates_programme_org
  ON public.scientific_candidates (programme_id, organisation_id);
CREATE INDEX IF NOT EXISTS idx_scientific_candidates_reviewer_id
  ON public.scientific_candidates (reviewer_id);

CREATE INDEX IF NOT EXISTS idx_scientific_engine_job_events_actor_id
  ON public.scientific_engine_job_events (actor_id);
CREATE INDEX IF NOT EXISTS idx_scientific_engine_job_events_job_org
  ON public.scientific_engine_job_events (job_id, organisation_id);

CREATE INDEX IF NOT EXISTS idx_scientific_engine_jobs_created_by
  ON public.scientific_engine_jobs (created_by);
CREATE INDEX IF NOT EXISTS idx_scientific_engine_jobs_programme_org
  ON public.scientific_engine_jobs (programme_id, organisation_id);

CREATE INDEX IF NOT EXISTS idx_scientific_workflow_events_actor_id
  ON public.scientific_workflow_events (actor_id);
CREATE INDEX IF NOT EXISTS idx_scientific_workflow_events_step_instance_org
  ON public.scientific_workflow_events (workflow_step_id, organisation_id, workflow_instance_id);
CREATE INDEX IF NOT EXISTS idx_scientific_workflow_events_instance_org
  ON public.scientific_workflow_events (workflow_instance_id, organisation_id);
CREATE INDEX IF NOT EXISTS idx_scientific_workflow_events_step_org
  ON public.scientific_workflow_events (workflow_step_id, organisation_id);

CREATE INDEX IF NOT EXISTS idx_scientific_workflow_instances_project_org
  ON public.scientific_workflow_instances (project_id, organisation_id);
CREATE INDEX IF NOT EXISTS idx_scientific_workflow_instances_started_by
  ON public.scientific_workflow_instances (started_by);
CREATE INDEX IF NOT EXISTS idx_scientific_workflow_instances_template_version
  ON public.scientific_workflow_instances (template_id, template_key, template_version);

CREATE INDEX IF NOT EXISTS idx_scientific_workflow_steps_completed_by
  ON public.scientific_workflow_steps (completed_by);
CREATE INDEX IF NOT EXISTS idx_scientific_workflow_steps_instance_org
  ON public.scientific_workflow_steps (workflow_instance_id, organisation_id);
