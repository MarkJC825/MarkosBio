-- Extend shared evidence, immutable versioning and audit infrastructure to Phase 3 research records.
alter table public.record_versions drop constraint if exists record_versions_entity_type_check;
alter table public.record_versions add constraint record_versions_entity_type_check
 check (entity_type in ('programmes','targets','compounds','evidence_sources','experiments','screening_jobs','candidate_assessments','assay_results','evidence_relationships','vaccine_research_records','immunoinformatics_analyses','diagnostic_research_records'));

alter table public.evidence_relationships drop constraint if exists evidence_relationships_source_type_check;
alter table public.evidence_relationships add constraint evidence_relationships_source_type_check
 check (source_type in ('programme','target','compound','evidence','experiment','assay_observation','screen_job','candidate_assessment','stage_gate','vaccine_candidate','immunoinformatics_analysis','diagnostic_research'));
alter table public.evidence_relationships drop constraint if exists evidence_relationships_target_type_check;
alter table public.evidence_relationships add constraint evidence_relationships_target_type_check
 check (target_type in ('programme','target','compound','evidence','experiment','assay_observation','screen_job','candidate_assessment','stage_gate','vaccine_candidate','immunoinformatics_analysis','diagnostic_research'));

do $$
declare t text;
begin
 foreach t in array array['vaccine_research_records','immunoinformatics_analyses','diagnostic_research_records'] loop
  execute format('drop trigger if exists capture_version_%I on public.%I',t,t);
  execute format('create trigger capture_version_%I after insert or update or delete on public.%I for each row execute function private.capture_record_version()',t,t);
  execute format('drop trigger if exists audit_%I_changes on public.%I',t,t);
  execute format('create trigger audit_%I_changes after insert or update or delete on public.%I for each row execute function private.capture_research_audit_event()',t,t);
 end loop;
end $$;
