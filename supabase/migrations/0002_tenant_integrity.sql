-- Tenant integrity: prevent cross-organisation references even when a user
-- belongs to more than one organisation. Apply after 0001_discovery_core.sql.
alter table public.programmes add constraint programmes_id_org_unique unique(id,organisation_id);
alter table public.targets add constraint targets_id_org_unique unique(id,organisation_id);
alter table public.compounds add constraint compounds_id_org_unique unique(id,organisation_id);
alter table public.evidence_sources add constraint evidence_sources_id_org_unique unique(id,organisation_id);
alter table public.screening_jobs add constraint screening_jobs_id_org_unique unique(id,organisation_id);
alter table public.experiments add constraint experiments_id_org_unique unique(id,organisation_id);

alter table public.targets add constraint targets_programme_same_org_fk
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null (programme_id);
alter table public.compounds add constraint compounds_programme_same_org_fk
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null (programme_id);
alter table public.target_evidence add constraint target_evidence_target_same_org_fk
 foreign key(target_id,organisation_id) references public.targets(id,organisation_id) on delete cascade;
alter table public.target_evidence add constraint target_evidence_source_same_org_fk
 foreign key(evidence_source_id,organisation_id) references public.evidence_sources(id,organisation_id) on delete cascade;
alter table public.compound_evidence add constraint compound_evidence_compound_same_org_fk
 foreign key(compound_id,organisation_id) references public.compounds(id,organisation_id) on delete cascade;
alter table public.compound_evidence add constraint compound_evidence_source_same_org_fk
 foreign key(evidence_source_id,organisation_id) references public.evidence_sources(id,organisation_id) on delete cascade;
alter table public.screening_jobs add constraint screening_jobs_programme_same_org_fk
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null (programme_id);
alter table public.screening_jobs add constraint screening_jobs_target_same_org_fk
 foreign key(target_id,organisation_id) references public.targets(id,organisation_id) on delete set null (target_id);
alter table public.screening_results add constraint screening_results_job_same_org_fk
 foreign key(screening_job_id,organisation_id) references public.screening_jobs(id,organisation_id) on delete cascade;
alter table public.screening_results add constraint screening_results_compound_same_org_fk
 foreign key(compound_id,organisation_id) references public.compounds(id,organisation_id) on delete cascade;
alter table public.experiments add constraint experiments_programme_same_org_fk
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null (programme_id);
alter table public.experiments add constraint experiments_target_same_org_fk
 foreign key(target_id,organisation_id) references public.targets(id,organisation_id) on delete set null (target_id);
alter table public.experiments add constraint experiments_compound_same_org_fk
 foreign key(compound_id,organisation_id) references public.compounds(id,organisation_id) on delete set null (compound_id);
alter table public.assay_results add constraint assay_results_experiment_same_org_fk
 foreign key(experiment_id,organisation_id) references public.experiments(id,organisation_id) on delete cascade;
alter table public.candidate_assessments add constraint candidate_assessments_programme_same_org_fk
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete cascade;
alter table public.candidate_assessments add constraint candidate_assessments_compound_same_org_fk
 foreign key(compound_id,organisation_id) references public.compounds(id,organisation_id) on delete cascade;
alter table public.research_files add constraint research_files_programme_same_org_fk
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null (programme_id);

-- Safe first-workspace bootstrap. A user can create an organisation only for
-- their own authenticated identity; membership is created atomically as owner.
create or replace function public.create_workspace(workspace_name text, workspace_slug text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare new_org_id uuid;
begin
 if auth.uid() is null then
  raise exception 'Authentication required';
 end if;
 if length(trim(workspace_name)) < 2 or length(trim(workspace_name)) > 160 then
  raise exception 'Workspace name must be between 2 and 160 characters';
 end if;
 if workspace_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
  raise exception 'Workspace slug is invalid';
 end if;
 insert into public.organisations(name,slug) values(trim(workspace_name),workspace_slug)
 returning id into new_org_id;
 insert into public.organisation_memberships(organisation_id,user_id,role)
 values(new_org_id,auth.uid(),'owner');
 return new_org_id;
end;
$$;
revoke all on function public.create_workspace(text,text) from public;
grant execute on function public.create_workspace(text,text) to authenticated;
