-- Persist active programme preference per authenticated user and organisation.
create table if not exists public.user_workspace_preferences (
 user_id uuid not null references auth.users(id) on delete cascade,
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 active_programme_id uuid references public.programmes(id) on delete set null,
 updated_at timestamptz not null default now(),
 primary key(user_id,organisation_id)
);
alter table public.user_workspace_preferences enable row level security;
drop policy if exists user_workspace_preferences_read on public.user_workspace_preferences;
create policy user_workspace_preferences_read on public.user_workspace_preferences
 for select using(user_id=auth.uid() and private.is_org_member(organisation_id));
drop policy if exists user_workspace_preferences_insert on public.user_workspace_preferences;
create policy user_workspace_preferences_insert on public.user_workspace_preferences
 for insert with check(user_id=auth.uid() and private.is_org_member(organisation_id));
drop policy if exists user_workspace_preferences_update on public.user_workspace_preferences;
create policy user_workspace_preferences_update on public.user_workspace_preferences
 for update using(user_id=auth.uid() and private.is_org_member(organisation_id))
 with check(user_id=auth.uid() and private.is_org_member(organisation_id));
grant select,insert,update on public.user_workspace_preferences to authenticated;

create or replace function private.validate_active_programme_preference()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if not exists(select 1 from public.organisation_memberships m where m.organisation_id=new.organisation_id and m.user_id=new.user_id) then
  raise exception 'Preference owner must be a member of the selected organisation';
 end if;
 if new.active_programme_id is not null and not exists(select 1 from public.programmes p where p.id=new.active_programme_id and p.organisation_id=new.organisation_id) then
  raise exception 'Active programme must belong to the selected organisation';
 end if;
 new.updated_at:=now();
 return new;
end;
$$;
revoke all on function private.validate_active_programme_preference() from public;
drop trigger if exists validate_active_programme_preference on public.user_workspace_preferences;
create trigger validate_active_programme_preference before insert or update on public.user_workspace_preferences for each row execute function private.validate_active_programme_preference();
