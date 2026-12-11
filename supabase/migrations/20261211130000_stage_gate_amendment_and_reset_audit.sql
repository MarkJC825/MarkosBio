create table if not exists public.stage_gate_decision_events (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid not null references public.programmes(id) on delete cascade,
 decision_id uuid,
 actor_id uuid not null references auth.users(id),
 event_type text not null check(event_type in ('decision_amended','decision_reset')),
 previous_record jsonb not null,
 new_record jsonb,
 created_at timestamptz not null default now()
);
create index if not exists stage_gate_decision_events_org_programme_idx on public.stage_gate_decision_events(organisation_id,programme_id,created_at desc);
alter table public.stage_gate_decision_events enable row level security;
drop policy if exists stage_gate_decision_events_select_member on public.stage_gate_decision_events;
create policy stage_gate_decision_events_select_member on public.stage_gate_decision_events for select to authenticated
 using(exists(select 1 from public.organisation_memberships m where m.organisation_id=stage_gate_decision_events.organisation_id and m.user_id=auth.uid()));
revoke insert,update,delete on public.stage_gate_decision_events from anon,authenticated;

create or replace function private.amend_stage_gate_decision(p_decision_id uuid,p_gate_outcome text,p_rationale text,p_conditions text default '')
returns boolean language plpgsql security definer set search_path='' as $$
declare v_gate public.stage_gate_decisions%rowtype; v_members integer; v_role text; v_old jsonb; v_new jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if length(trim(coalesce(p_rationale,'')))<5 then raise exception 'A scientific rationale of at least five characters is required'; end if;
 if p_gate_outcome not in ('Advance to Wet-Lab Validation','Advance to Next Discovery Stage','Conditional Hold (More Evidence Required)','No-Go / Archive') then raise exception 'Invalid gate outcome'; end if;
 select * into v_gate from public.stage_gate_decisions where id=p_decision_id for update;
 if not found or v_gate.status='pending' then raise exception 'A recorded stage-gate decision is required'; end if;
 select count(*),max(m.role) filter(where m.user_id=auth.uid()) into v_members,v_role from public.organisation_memberships m where m.organisation_id=v_gate.organisation_id;
 if v_members=1 then
  if v_role<>'owner' then raise exception 'Only the sole workspace owner may amend this decision'; end if;
 elsif v_role not in ('owner','admin','principal_investigator','reviewer') then raise exception 'Authorised governance reviewer required';
 end if;
 v_old:=to_jsonb(v_gate);
 update public.stage_gate_decisions set gate_outcome=p_gate_outcome,decision_rationale=trim(p_rationale),conditions=coalesce(p_conditions,'')
 where id=p_decision_id returning to_jsonb(stage_gate_decisions.*) into v_new;
 insert into public.stage_gate_decision_events(organisation_id,programme_id,decision_id,actor_id,event_type,previous_record,new_record)
 values(v_gate.organisation_id,v_gate.programme_id,v_gate.id,auth.uid(),'decision_amended',v_old,v_new);
 return true;
end $$;
revoke all on function private.amend_stage_gate_decision(uuid,text,text,text) from public;
grant usage on schema private to authenticated;
grant execute on function private.amend_stage_gate_decision(uuid,text,text,text) to authenticated;
create or replace function public.amend_stage_gate_decision(p_decision_id uuid,p_gate_outcome text,p_rationale text,p_conditions text default '')
returns boolean language sql security invoker set search_path='' as $$ select private.amend_stage_gate_decision(p_decision_id,p_gate_outcome,p_rationale,p_conditions) $$;
revoke all on function public.amend_stage_gate_decision(uuid,text,text,text) from public,anon;
grant execute on function public.amend_stage_gate_decision(uuid,text,text,text) to authenticated;

create or replace function private.reset_stage_gate_decision(p_decision_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_gate public.stage_gate_decisions%rowtype; v_members integer; v_role text; v_old jsonb; v_current_stage text;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into v_gate from public.stage_gate_decisions where id=p_decision_id for update;
 if not found or v_gate.status='pending' then raise exception 'A recorded decision is required to reset'; end if;
 select count(*),max(m.role) filter(where m.user_id=auth.uid()) into v_members,v_role from public.organisation_memberships m where m.organisation_id=v_gate.organisation_id;
 if v_members<>1 or v_role<>'owner' or v_gate.created_by<>auth.uid() then raise exception 'Reset is available only to the sole owner who created this decision'; end if;
 select p.discovery_stage into v_current_stage from public.programmes p where p.id=v_gate.programme_id and p.organisation_id=v_gate.organisation_id for update;
 if not found then raise exception 'Research programme not found'; end if;
 if v_gate.status='approved' and v_current_stage<>v_gate.to_stage then raise exception 'Cannot reset because the programme has progressed beyond this decision'; end if;
 if v_gate.status<>'approved' and v_current_stage<>v_gate.from_stage then raise exception 'Cannot reset because the programme stage has changed since this decision'; end if;
 v_old:=to_jsonb(v_gate);
 if v_gate.status='approved' then update public.programmes set discovery_stage=v_gate.from_stage where id=v_gate.programme_id and organisation_id=v_gate.organisation_id; end if;
 insert into public.stage_gate_decision_events(organisation_id,programme_id,decision_id,actor_id,event_type,previous_record,new_record)
 values(v_gate.organisation_id,v_gate.programme_id,v_gate.id,auth.uid(),'decision_reset',v_old,null);
 delete from public.stage_gate_decisions where id=v_gate.id;
 return true;
end $$;
revoke all on function private.reset_stage_gate_decision(uuid) from public;
grant execute on function private.reset_stage_gate_decision(uuid) to authenticated;
create or replace function public.reset_stage_gate_decision(p_decision_id uuid)
returns boolean language sql security invoker set search_path='' as $$ select private.reset_stage_gate_decision(p_decision_id) $$;
revoke all on function public.reset_stage_gate_decision(uuid) from public,anon;
grant execute on function public.reset_stage_gate_decision(uuid) to authenticated;
