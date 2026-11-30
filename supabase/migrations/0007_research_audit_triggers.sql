create or replace function private.capture_research_audit_event()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare row_data jsonb; prior_data jsonb; org_id uuid; record_id uuid; actor uuid;
begin
 if tg_op='DELETE' then row_data:=null; prior_data:=to_jsonb(old); org_id:=(prior_data->>'organisation_id')::uuid; record_id:=(prior_data->>'id')::uuid;
 else row_data:=to_jsonb(new); prior_data:=case when tg_op='UPDATE' then to_jsonb(old) else null end; org_id:=(row_data->>'organisation_id')::uuid; record_id:=(row_data->>'id')::uuid; end if;
 actor:=auth.uid();
 insert into public.audit_events(organisation_id,actor_id,action,entity_type,entity_id,change_summary)
 values(org_id,actor,lower(tg_op),tg_table_name,record_id,jsonb_build_object('before',prior_data,'after',row_data));
 if tg_op='DELETE' then return old; end if; return new;
end $$;
revoke all on function private.capture_research_audit_event() from public,anon,authenticated;
do $$ declare t text; begin
 foreach t in array array['programmes','targets','compounds','evidence_sources','experiments','screening_jobs','candidate_assessments','assay_results','evidence_relationships'] loop
 execute format('drop trigger if exists audit_%I_changes on public.%I',t,t);
 execute format('create trigger audit_%I_changes after insert or update or delete on public.%I for each row execute function private.capture_research_audit_event()',t,t);
 end loop;
end $$;
