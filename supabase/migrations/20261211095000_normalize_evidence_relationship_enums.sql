-- Normalize evidence relationship vocabulary to the four supported semantic values.
-- Preserve existing links by mapping legacy relationship labels before tightening the check.
begin;

update public.evidence_relationships
set relationship = case relationship
  when 'derived_from' then 'supports'
  when 'measured_in' then 'informs'
  when 'tests_target' then 'informs'
  when 'screens_against' then 'informs'
  when 'identified_in' then 'contextualizes'
  when 'same_as' then 'contextualizes'
  when 'supersedes' then 'contextualizes'
  when 'context_for' then 'contextualizes'
  when 'associated_with' then 'contextualizes'
  else relationship
end
where relationship not in ('supports', 'contradicts', 'contextualizes', 'informs');

-- Mapping legacy labels can converge two formerly distinct links. Keep the oldest
-- row for each resulting relationship identity to satisfy the existing unique key.
with ranked as (
  select id,
         row_number() over (
           partition by organisation_id, source_type, source_id, target_type, target_id, relationship
           order by created_at asc nulls last, id asc
         ) as duplicate_rank
  from public.evidence_relationships
)
delete from public.evidence_relationships er
using ranked r
where er.id = r.id and r.duplicate_rank > 1;

alter table public.evidence_relationships
  drop constraint if exists evidence_relationships_relationship_check;

alter table public.evidence_relationships
  add constraint evidence_relationships_relationship_check
  check (relationship = any (array['supports'::text, 'contradicts'::text, 'contextualizes'::text, 'informs'::text));

commit;
