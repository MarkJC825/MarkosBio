-- Cover Phase 3/4 foreign keys and keep organisation-scoped joins efficient.
create index if not exists biological_records_created_by_idx on public.biological_records(created_by);
create index if not exists biological_records_disease_org_fk_idx on public.biological_records(disease_investigation_id,organisation_id);
create index if not exists biological_records_target_org_fk_idx on public.biological_records(target_id,organisation_id);
create index if not exists disease_investigations_created_by_idx on public.disease_investigations(created_by);
create index if not exists pathogen_variants_created_by_idx on public.pathogen_variants(created_by);
create index if not exists pathogen_variants_disease_org_fk_idx on public.pathogen_variants(disease_investigation_id,organisation_id);
create index if not exists targets_disease_org_fk_idx on public.targets(disease_investigation_id,organisation_id);

create index if not exists vaccine_research_created_by_fk_idx on public.vaccine_research_records(created_by);
create index if not exists vaccine_research_disease_org_fk_idx on public.vaccine_research_records(disease_investigation_id,organisation_id);
create index if not exists vaccine_research_biological_org_fk_idx on public.vaccine_research_records(biological_record_id,organisation_id);
create index if not exists vaccine_research_programme_org_fk_idx on public.vaccine_research_records(programme_id,organisation_id);
create index if not exists immunoinformatics_created_by_fk_idx on public.immunoinformatics_analyses(created_by);
create index if not exists immunoinformatics_disease_org_fk_idx on public.immunoinformatics_analyses(disease_investigation_id,organisation_id);
create index if not exists immunoinformatics_biological_org_fk_idx on public.immunoinformatics_analyses(biological_record_id,organisation_id);
create index if not exists immunoinformatics_programme_org_fk_idx on public.immunoinformatics_analyses(programme_id,organisation_id);
create index if not exists diagnostic_research_created_by_fk_idx on public.diagnostic_research_records(created_by);
create index if not exists diagnostic_research_disease_org_fk_idx on public.diagnostic_research_records(disease_investigation_id,organisation_id);
create index if not exists diagnostic_research_target_org_fk_idx on public.diagnostic_research_records(target_record_id,organisation_id);
create index if not exists diagnostic_research_programme_org_fk_idx on public.diagnostic_research_records(programme_id,organisation_id);

create index if not exists programme_governance_created_by_fk_idx on public.programme_governance_charters(created_by);
create index if not exists programme_governance_programme_org_fk_idx on public.programme_governance_charters(programme_id,organisation_id);
create index if not exists programme_governance_lead_fk_idx on public.programme_governance_charters(programme_lead_id);
create index if not exists programme_governance_supervisor_fk_idx on public.programme_governance_charters(supervisor_id);
create index if not exists programme_milestones_created_by_fk_idx on public.programme_milestones(created_by);
create index if not exists programme_milestones_owner_fk_idx on public.programme_milestones(owner_id);
create index if not exists programme_milestones_programme_org_fk_idx on public.programme_milestones(programme_id,organisation_id);
create index if not exists programme_reviews_created_by_fk_idx on public.programme_reviews(created_by);
create index if not exists programme_reviews_reviewer_fk_idx on public.programme_reviews(reviewer_id);
create index if not exists programme_reviews_programme_org_fk_idx on public.programme_reviews(programme_id,organisation_id);
create index if not exists stage_gate_decisions_created_by_fk_idx on public.stage_gate_decisions(created_by);
create index if not exists stage_gate_decisions_reviewer_fk_idx on public.stage_gate_decisions(reviewer_id);
create index if not exists stage_gate_decisions_programme_org_fk_idx on public.stage_gate_decisions(programme_id,organisation_id);
