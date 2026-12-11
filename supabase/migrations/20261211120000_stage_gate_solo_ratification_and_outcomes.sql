drop function if exists public.decide_stage_gate(uuid,text,text,text);
drop function if exists private.decide_stage_gate(uuid,text,text,text);

-- Stage-gate outcomes, rationale, and auditable solo-owner ratification.
alter table public.stage_gate_decisions
  add column if not exists gate_outcome text,
  add column if not exists governance_mode text not null default 'two_person_review',
  add column if not exists ratified_by uuid references auth.users(id) on delete set null;
alter table public.stage_gate_decisions
  drop constraint if exists stage_gate_decisions_gate_outcome_check;
alter table public.stage_gate_decisions
  add constraint stage_gate_decisions_gate_outcome_check
  check (gate_outcome is null or gate_outcome in (
    'Advance to Wet-Lab Validation',
    'Advance to Next Discovery Stage',
    'Conditional Hold (More Evidence Required)',
    'No-Go / Archive'
  ));
alter table public.stage_gate_decisions
  drop constraint if exists stage_gate_decisions_governance_mode_check;
alter table public.stage_gate_decisions
  add constraint stage_gate_decisions_governance_mode_check
  check (governance_mode in ('two_person_review','solo_owner_ratification'));

create or replace function private.decide_stage_gate(
 p_decision_id uuid,p_status text,p_rationale text,p_conditions text default '',p_gate_outcome text default null
) returns boolean language plpgsql security definer set search_path=''
as $$
declare
 v_gate public.stage_gate_decisions%rowtype;
 v_stage text;
 v_member_count integer;
 v_actor_role text;
 v_stages text[]:=array['discovery','target_assessment','hit_identification','hit_to_lead','lead_optimisation','preclinical'];
 v_count integer;v_all_linked boolean;v_length integer;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if p_status not in ('approved','held','rejected') then raise exception 'Invalid stage-gate decision'; end if;
 if length(trim(coalesce(p_rationale,'')))<5 then raise exception 'A written scientific rationale is required'; end if;
 if p_gate_outcome is not null and p_gate_outcome not in ('Advance to Wet-Lab Validation','Advance to Next Discovery Stage','Conditional Hold (More Evidence Required)','No-Go / Archive') then raise exception 'Invalid gate outcome'; end if;
 select g.* into v_gate from public.stage_gate_decisions g where g.id=p_decision_id for update;
 if not found then raise exception 'Stage-gate request not found'; end if;
 select count(*) into v_member_count
 from public.organisation_memberships m where m.organisation_id=v_gate.organisation_id;
 select m.role into v_actor_role
 from public.organisation_memberships m
 where m.organisation_id=v_gate.organisation_id and m.user_id=auth.uid();
 if not exists(select 1 from public.organisation_memberships m where m.organisation_id=v_gate.organisation_id and m.user_id=auth.uid() and m.role=any(array['owner','admin','principal_investigator','reviewer'])) then raise exception 'Authorised reviewer role required'; end if;
 if v_gate.created_by=auth.uid() then
   if v_member_count<>1 or v_actor_role<>'owner' then raise exception 'Submitter cannot decide their own stage gate'; end if;
   update public.stage_gate_decisions set governance_mode='solo_owner_ratification' where id=p_decision_id;
 else
   if v_member_count=1 then raise exception 'Solo-owner workspace must be ratified by its owner'; end if;
   update public.stage_gate_decisions set governance_mode='two_person_review' where id=p_decision_id;
 end if;
 if v_gate.status<>'pending' then raise exception 'Stage-gate request is no longer pending'; end if;
 if array_position(v_stages,v_gate.to_stage)<>array_position(v_stages,v_gate.from_stage)+1 then raise exception 'Stage-gate progression must be sequential'; end if;
 if jsonb_typeof(v_gate.submitted_version_reference->'recordVersionIds')<>'array' then raise exception 'Pinned record versions are missing'; end if;
 v_length:=jsonb_array_length(v_gate.submitted_version_reference->'recordVersionIds');
 if v_length<1 or v_length>50 then raise exception 'Invalid pinned record version count'; end if;
 select count(distinct rv.id),coalesce(bool_and((rv.entity_type='programmes' and rv.entity_id=v_gate.programme_id) or rv.snapshot->>'programme_id'=v_gate.programme_id::text),false)
 into v_count,v_all_linked
 from public.record_versions rv
 join lateral jsonb_array_elements_text(v_gate.submitted_version_reference->'recordVersionIds') x(version_id) on rv.id=x.version_id::uuid
 where rv.organisation_id=v_gate.organisation_id;
 if v_count<>v_length or not v_all_linked then raise exception 'Pinned record versions are unavailable or do not belong to this programme'; end if;
 select p.discovery_stage into v_stage from public.programmes p where p.id=v_gate.programme_id and p.organisation_id=v_gate.organisation_id for update;
 if not found or v_stage<>v_gate.from_stage then raise exception 'Programme stage changed since submission'; end if;
 update public.stage_gate_decisions set status=p_status,reviewer_id=auth.uid(),decision_rationale=trim(p_rationale),conditions=coalesce(p_conditions,''),gate_outcome=p_gate_outcome,ratified_by=case when v_gate.created_by=auth.uid() then auth.uid() else null end,decided_at=now()
 where id=p_decision_id;
 if p_status='approved' then
  update public.programmes set discovery_stage=v_gate.to_stage where id=v_gate.programme_id and organisation_id=v_gate.organisation_id and discovery_stage=v_gate.from_stage;
  if not found then raise exception 'Programme stage could not be advanced'; end if;
 end if;
 return true;
end;
$$;
revoke all on function private.decide_stage_gate(uuid,text,text,text,text) from public;
grant usage on schema private to authenticated;
grant execute on function private.decide_stage_gate(uuid,text,text,text,text) to authenticated;
create or replace function public.decide_stage_gate(
 p_decision_id uuid,p_status text,p_rationale text,p_conditions text default '',p_gate_outcome text default null
) returns boolean language sql security invoker set search_path=''
as $$ select private.decide_stage_gate(p_decision_id,p_status,p_rationale,p_conditions,p_gate_outcome) $$;
revoke all on function public.decide_stage_gate(uuid,text,text,text,text) from public,anon;
grant execute on function public.decide_stage_gate(uuid,text,text,text,text) to authenticated;
