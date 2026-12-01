-- Cover the composite programme foreign keys introduced in Phase 5.
create index if not exists disease_investigations_programme_org_fk_idx
  on public.disease_investigations(programme_id, organisation_id)
  where programme_id is not null;
create index if not exists biological_records_programme_org_fk_idx
  on public.biological_records(programme_id, organisation_id)
  where programme_id is not null;
create index if not exists evidence_relationships_programme_org_fk_idx
  on public.evidence_relationships(programme_id, organisation_id)
  where programme_id is not null;
create index if not exists immunoinformatics_reviewed_by_fk_idx
  on public.immunoinformatics_analyses(reviewed_by)
  where reviewed_by is not null;
