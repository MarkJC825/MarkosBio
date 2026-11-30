create or replace function private.validate_stage_gate_submission()
returns trigger language plpgsql set search_path=''
as $$
declare v_count integer;v_all_linked boolean;v_length integer;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if new.created_by is not null and new.created_by<>auth.uid() then raise exception 'Stage-gate submitter must be the authenticated user'; end if;
 new.created_by:=auth.uid();
 if new.status<>'pending' or new.reviewer_id is not null or new.decided_at is not null then raise exception 'New stage-gate submissions must be pending and undecided'; end if;
 if jsonb_typeof(new.submitted_version_reference->'recordVersionIds')<>'array' then raise exception 'Pin immutable record versions before submitting'; end if;
 v_length:=jsonb_array_length(new.submitted_version_reference->'recordVersionIds');
 if v_length<1 or v_length>50 then raise exception 'Pin between 1 and 50 immutable record versions'; end if;
 select count(distinct rv.id),coalesce(bool_and((rv.entity_type='programmes' and rv.entity_id=new.programme_id) or rv.snapshot->>'programme_id'=new.programme_id::text),false)
 into v_count,v_all_linked
 from public.record_versions rv
 join lateral jsonb_array_elements_text(new.submitted_version_reference->'recordVersionIds') x(version_id) on rv.id=x.version_id::uuid
 where rv.organisation_id=new.organisation_id;
 if v_count<>v_length or not v_all_linked then raise exception 'Every pinned immutable version must belong to this organisation and selected programme'; end if;
 return new;
end;
$$;
revoke all on function private.validate_stage_gate_submission() from public;
drop trigger if exists validate_stage_gate_submission on public.stage_gate_decisions;
create trigger validate_stage_gate_submission before insert on public.stage_gate_decisions for each row execute function private.validate_stage_gate_submission();

drop policy if exists stage_gate_decisions_reviewer_update on public.stage_gate_decisions;

create or replace function private.decide_stage_gate(
 p_decision_id uuid,p_status text,p_rationale text,p_conditions text default ''
) returns boolean language plpgsql security definer set search_path=''
as $$
declare v_gate public.stage_gate_decisions%rowtype;v_stage text;v_stages text[]:=array['discovery','target_assessment','hit_identification','hit_to_lead','lead_optimisation','preclinical'];v_count integer;v_all_linked boolean;v_length integer;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if p_status not in ('approved','held','rejected') then raise exception 'Invalid stage-gate decision'; end if;
 if length(trim(coalesce(p_rationale,'')))<5 then raise exception 'A written rationale is required'; end if;
 select g.* into v_gate from public.stage_gate_decisions g where g.id=p_decision_id for update;
 if not found then raise exception 'Stage-gate request not found'; end if;
 if not exists(select 1 from public.organisation_memberships m where m.organisation_id=v_gate.organisation_id and m.user_id=auth.uid() and m.role=any(array['owner','admin','principal_investigator','reviewer'])) then raise exception 'Reviewer role required'; end if;
 if v_gate.created_by=auth.uid() then raise exception 'Submitter cannot decide their own stage gate'; end if;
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
 update public.stage_gate_decisions set status=p_status,reviewer_id=auth.uid(),decision_rationale=trim(p_rationale),conditions=coalesce(p_conditions,''),decided_at=now() where id=p_decision_id;
 if p_status='approved' then
  update public.programmes set discovery_stage=v_gate.to_stage where id=v_gate.programme_id and organisation_id=v_gate.organisation_id and discovery_stage=v_gate.from_stage;
  if not found then raise exception 'Programme stage could not be advanced'; end if;
 end if;
 return true;
end;
$$;
revoke all on function private.decide_stage_gate(uuid,text,text,text) from public;
grant usage on schema private to authenticated;
grant execute on function private.decide_stage_gate(uuid,text,text,text) to authenticated;
