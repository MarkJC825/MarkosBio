-- Audit library and scientific-candidate lifecycle changes in the shared research audit stream.
drop trigger if exists audit_compound_libraries_changes on public.compound_libraries;
create trigger audit_compound_libraries_changes
after insert or update or delete on public.compound_libraries
for each row execute function private.capture_research_audit_event();

drop trigger if exists audit_scientific_candidates_changes on public.scientific_candidates;
create trigger audit_scientific_candidates_changes
after insert or update or delete on public.scientific_candidates
for each row execute function private.capture_research_audit_event();
