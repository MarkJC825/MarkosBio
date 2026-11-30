create or replace function private.validate_programme_charter_members()
returns trigger language plpgsql set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if not exists(select 1 from public.organisation_memberships m where m.organisation_id=new.organisation_id and m.user_id=auth.uid()) then raise exception 'Workspace membership required'; end if;
 if new.programme_lead_id is not null and not exists(select 1 from public.organisation_memberships m where m.organisation_id=new.organisation_id and m.user_id=new.programme_lead_id) then raise exception 'Programme lead must belong to this organisation'; end if;
 if new.supervisor_id is not null and not exists(select 1 from public.organisation_memberships m where m.organisation_id=new.organisation_id and m.user_id=new.supervisor_id) then raise exception 'Supervisor must belong to this organisation'; end if;
 if tg_op='INSERT' then new.created_by:=auth.uid(); else new.created_by:=old.created_by; end if;
 return new;
end;
$$;
create or replace function private.validate_programme_milestone_owner()
returns trigger language plpgsql set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if not exists(select 1 from public.organisation_memberships m where m.organisation_id=new.organisation_id and m.user_id=auth.uid()) then raise exception 'Workspace membership required'; end if;
 if new.owner_id is not null and not exists(select 1 from public.organisation_memberships m where m.organisation_id=new.organisation_id and m.user_id=new.owner_id) then raise exception 'Milestone owner must belong to this organisation'; end if;
 if tg_op='INSERT' then new.created_by:=auth.uid(); else new.created_by:=old.created_by; end if;
 return new;
end;
$$;
create or replace function private.validate_programme_review_reviewer()
returns trigger language plpgsql set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if new.reviewer_id is null or not exists(select 1 from public.organisation_memberships m where m.organisation_id=new.organisation_id and m.user_id=new.reviewer_id and m.user_id=auth.uid()) then raise exception 'Programme reviewer must be the authenticated workspace member'; end if;
 new.created_by:=auth.uid();
 return new;
end;
$$;
revoke all on function private.validate_programme_charter_members() from public;
revoke all on function private.validate_programme_milestone_owner() from public;
revoke all on function private.validate_programme_review_reviewer() from public;
drop trigger if exists validate_programme_charter_members on public.programme_governance_charters;
create trigger validate_programme_charter_members before insert or update on public.programme_governance_charters for each row execute function private.validate_programme_charter_members();
drop trigger if exists validate_programme_milestone_owner on public.programme_milestones;
create trigger validate_programme_milestone_owner before insert or update on public.programme_milestones for each row execute function private.validate_programme_milestone_owner();
drop trigger if exists validate_programme_review_reviewer on public.programme_reviews;
create trigger validate_programme_review_reviewer before insert or update on public.programme_reviews for each row execute function private.validate_programme_review_reviewer();
