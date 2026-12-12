-- PostgREST's on_conflict parameter infers a non-partial unique index.
-- Nullable source fields remain safe because PostgreSQL treats NULL values as distinct.
DROP INDEX IF EXISTS public.research_artifacts_job_storage_uidx;
CREATE UNIQUE INDEX research_artifacts_job_storage_uidx
  ON public.research_artifacts(source_engine_job_id,storage_path);
COMMENT ON INDEX public.research_artifacts_job_storage_uidx IS
  'Makes worker artifact persistence idempotent per job and attempt-scoped storage object; nullable unlinked artifacts remain independently insertable.';
