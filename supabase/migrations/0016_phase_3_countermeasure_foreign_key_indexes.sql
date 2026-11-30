-- Cover every Phase 3 foreign key with an index for join and delete/update checks.
create index if not exists vaccine_research_created_by_idx on public.vaccine_research_records(created_by);
create index if not exists vaccine_research_disease_org_fk_idx on public.vaccine_research_records(disease_investigation_id,organisation_id);
create index if not exists vaccine_research_biological_org_fk_idx on public.vaccine_research_records(biological_record_id,organisation_id);
create index if not exists vaccine_research_programme_org_fk_idx on public.vaccine_research_records(programme_id,organisation_id);

create index if not exists immunoinformatics_created_by_idx on public.immunoinformatics_analyses(created_by);
create index if not exists immunoinformatics_disease_org_fk_idx on public.immunoinformatics_analyses(disease_investigation_id,organisation_id);
create index if not exists immunoinformatics_biological_org_fk_idx on public.immunoinformatics_analyses(biological_record_id,organisation_id);
create index if not exists immunoinformatics_programme_org_fk_idx on public.immunoinformatics_analyses(programme_id,organisation_id);

create index if not exists diagnostic_research_created_by_idx on public.diagnostic_research_records(created_by);
create index if not exists diagnostic_research_disease_org_fk_idx on public.diagnostic_research_records(disease_investigation_id,organisation_id);
create index if not exists diagnostic_research_target_org_fk_idx on public.diagnostic_research_records(target_record_id,organisation_id);
create index if not exists diagnostic_research_programme_org_fk_idx on public.diagnostic_research_records(programme_id,organisation_id);
