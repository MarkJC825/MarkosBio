-- Phase 3: separate vaccine, immunoinformatics and diagnostic research tracks.
create table public.vaccine_research_records (
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 disease_investigation_id uuid, biological_record_id uuid, programme_id uuid,
 antigen_name text not null check(length(trim(antigen_name)) between 2 and 240), antigen_type text not null default 'unclassified',
 organism text, sequence_accession text, construct_description text,
 candidate_status text not null default 'research_concept' check(candidate_status in ('research_concept','computationally_assessed','experimental_candidate','preclinical_evaluation','on_hold','rejected')),
 evidence_class text not null default 'unassessed' check(evidence_class in ('unassessed','literature_supported','computational_hypothesis','experimentally_observed','independently_replicated')),
 source_references text, limitations text, created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,organisation_id),
 foreign key(disease_investigation_id,organisation_id) references public.disease_investigations(id,organisation_id) on delete set null(disease_investigation_id),
 foreign key(biological_record_id,organisation_id) references public.biological_records(id,organisation_id) on delete set null(biological_record_id),
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null(programme_id)
);
create table public.immunoinformatics_analyses (
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 disease_investigation_id uuid, biological_record_id uuid, programme_id uuid,
 analysis_type text not null check(analysis_type in ('b_cell_epitope','t_cell_epitope','mhc_i_binding','mhc_ii_binding','conservation','population_coverage','other')),
 tool_name text not null, tool_version text, peptide_sequence text, epitope_region text, hla_allele text,
 binding_score numeric, binding_rank numeric check(binding_rank is null or binding_rank>=0),
 conservation_percent numeric check(conservation_percent is null or conservation_percent between 0 and 100),
 population_coverage_percent numeric check(population_coverage_percent is null or population_coverage_percent between 0 and 100),
 prediction_result jsonb not null default '{}'::jsonb,
 evidence_class text not null default 'computational_hypothesis' check(evidence_class in ('unassessed','literature_supported','computational_hypothesis','experimentally_observed','independently_replicated')),
 source_references text, limitations text, created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), unique(id,organisation_id),
 foreign key(disease_investigation_id,organisation_id) references public.disease_investigations(id,organisation_id) on delete set null(disease_investigation_id),
 foreign key(biological_record_id,organisation_id) references public.biological_records(id,organisation_id) on delete set null(biological_record_id),
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null(programme_id)
);
create table public.diagnostic_research_records (
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 disease_investigation_id uuid, target_record_id uuid, programme_id uuid,
 biomarker_name text not null check(length(trim(biomarker_name)) between 2 and 240), biomarker_type text not null default 'unclassified',
 organism text, specimen_type text, assay_format text,
 analytical_sensitivity numeric check(analytical_sensitivity is null or analytical_sensitivity between 0 and 100),
 analytical_specificity numeric check(analytical_specificity is null or analytical_specificity between 0 and 100),
 limit_of_detection text,
 clinical_validation_status text not null default 'not_assessed' check(clinical_validation_status in ('not_assessed','research_only','analytical_validation_in_progress','analytically_validated','clinical_validation_in_progress','clinically_validated')),
 evidence_class text not null default 'unassessed' check(evidence_class in ('unassessed','literature_supported','computational_hypothesis','experimentally_observed','independently_replicated')),
 source_references text, limitations text, created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,organisation_id),
 foreign key(disease_investigation_id,organisation_id) references public.disease_investigations(id,organisation_id) on delete set null(disease_investigation_id),
 foreign key(target_record_id,organisation_id) references public.targets(id,organisation_id) on delete set null(target_record_id),
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null(programme_id)
);
create index vaccine_research_org_created_idx on public.vaccine_research_records(organisation_id,created_at desc);
create index immunoinformatics_org_created_idx on public.immunoinformatics_analyses(organisation_id,created_at desc);
create index diagnostic_research_org_created_idx on public.diagnostic_research_records(organisation_id,created_at desc);
create index vaccine_research_disease_idx on public.vaccine_research_records(organisation_id,disease_investigation_id);
create index immunoinformatics_disease_idx on public.immunoinformatics_analyses(organisation_id,disease_investigation_id);
create index diagnostic_research_disease_idx on public.diagnostic_research_records(organisation_id,disease_investigation_id);
do $$
declare t text;
begin
 foreach t in array array['vaccine_research_records','immunoinformatics_analyses','diagnostic_research_records'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy %I on public.%I for select to authenticated using (private.is_org_member(organisation_id))',t||'_member_read',t);
  execute format('create policy %I on public.%I for insert to authenticated with check (private.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'',''researcher'']))',t||'_member_insert',t);
  execute format('create policy %I on public.%I for update to authenticated using (private.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'',''researcher''])) with check (private.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'',''researcher'']))',t||'_member_update',t);
  execute format('create policy %I on public.%I for delete to authenticated using (private.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'']))',t||'_member_delete',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
 end loop;
end $$;
create trigger vaccine_research_set_updated_at before update on public.vaccine_research_records for each row execute function public.set_updated_at();
create trigger diagnostic_research_set_updated_at before update on public.diagnostic_research_records for each row execute function public.set_updated_at();
comment on table public.vaccine_research_records is 'Vaccine antigen and construct research records; computational hypotheses are not experimental validation.';
comment on table public.immunoinformatics_analyses is 'Results and provenance from established immunoinformatics tools; predictions are not immunogenicity or efficacy validation.';
comment on table public.diagnostic_research_records is 'Diagnostic biomarker and assay research; analytical performance is distinct from clinical diagnostic validation.';
