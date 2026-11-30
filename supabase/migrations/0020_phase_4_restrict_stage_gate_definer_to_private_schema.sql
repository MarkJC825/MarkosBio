drop function if exists public.decide_stage_gate(uuid,text,text,text);
create or replace function private.decide_stage_gate(
 p_decision_id uuid,p_status text,p_rationale text,p_conditions text default ''
) returns boolean
language plpgsql security definer set search_path=''
as $$
declare v_gate public.stage_gate_decisions%rowtype;v_stage text;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if p_status not in ('approved','held','rejected') then raise exception 'Invalid stage-gate decision'; end if;
 if length(trim(coalesce(p_rationale,'')))<5 then raise exception 'A written rationale is required'; end if;
 select g.* into v_gate from public.stage_gate_decisions g where g.id=p_decision_id for update;
 if not found then raise exception 'Stage-gate request not found'; end if;
 if not exists(select 1 from public.organisation_memberships m where m.organisation_id=v_gate.organisation_id and m.user_id=auth.uid() and m.role=any(array['owner','admin','principal_investigator','reviewer'])) then raise exception 'Reviewer role required'; end if;
 if v_gate.created_by=auth.uid() then raise exception 'Submitter cannot decide their own stage gate'; end if;
 if v_gate.status<>'pending' then raise exception 'Stage-gate request is no longer pending'; end if;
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
create or replace function public.decide_stage_gate(
 p_decision_id uuid,p_status text,p_rationale text,p_conditions text default ''
) returns boolean language sql security invoker set search_path=''
as $$ select private.decide_stage_gate(p_decision_id,p_status,p_rationale,p_conditions) $$;
revoke all on function public.decide_stage_gate(uuid,text,text,text) from public;
revoke all on function public.decide_stage_gate(uuid,text,text,text) from anon;
grant execute on function public.decide_stage_gate(uuid,text,text,text) to authenticated;
