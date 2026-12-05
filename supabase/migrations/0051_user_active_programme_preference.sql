-- Persist the authenticated user's active programme within their organisation.
create table if not exists public.user_workspace_preferences (
 user_id uuid not null references auth.users(id) on delete cascade,
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 active_programme_id uuid,
 updated_at timestamptz not null default now(),
 primary key(user_id,organisation_id),
 foreign key(active_programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null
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
