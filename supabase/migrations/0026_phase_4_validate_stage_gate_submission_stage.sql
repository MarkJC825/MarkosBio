create or replace function private.validate_stage_gate_submission()
returns trigger language plpgsql set search_path=''
as $$
declare v_count integer;v_all_linked boolean;v_length integer;v_stage text;v_stages text[]:=array['discovery','target_assessment','hit_identification','hit_to_lead','lead_optimisation','preclinical'];
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if new.created_by is not null and new.created_by<>auth.uid() then raise exception 'Stage-gate submitter must be the authenticated user'; end if;
 new.created_by:=auth.uid();
 if new.status<>'pending' or new.reviewer_id is not null or new.decided_at is not null then raise exception 'New stage-gate submissions must be pending and undecided'; end if;
 if array_position(v_stages,new.to_stage)<>array_position(v_stages,new.from_stage)+1 then raise exception 'Stage-gate requests must follow the next sequential stage'; end if;
 select p.discovery_stage into v_stage from public.programmes p where p.id=new.programme_id and p.organisation_id=new.organisation_id;
 if not found or v_stage<>new.from_stage then raise exception 'Stage-gate source stage does not match the current programme stage'; end if;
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