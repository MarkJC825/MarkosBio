create or replace function private.create_workspace_impl(workspace_name text, workspace_slug text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare new_org_id uuid;
begin
 if auth.uid() is null then
  raise exception 'Authentication required';
 end if;
 if length(trim(workspace_name)) < 2 or length(trim(workspace_name)) > 160 then
  raise exception 'Workspace name must be between 2 and 160 characters';
 end if;
 if workspace_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
  raise exception 'Workspace slug is invalid';
 end if;
 insert into public.organisations(name,slug)
 values(trim(workspace_name),workspace_slug)
 returning id into new_org_id;
 insert into public.organisation_memberships(organisation_id,user_id,role)
 values(new_org_id,auth.uid(),'owner');
 return new_org_id;
end;
$$;
revoke all on function private.create_workspace_impl(text,text) from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.create_workspace_impl(text,text) to authenticated;

create or replace function public.create_workspace(workspace_name text, workspace_slug text)
returns uuid
language sql
security invoker
set search_path = pg_catalog, public
as $$
 select private.create_workspace_impl(workspace_name,workspace_slug);
$$;
revoke all on function public.create_workspace(text,text) from public,anon;
grant execute on function public.create_workspace(text,text) to authenticated,service_role;
comment on function public.create_workspace(text,text) is
'Authenticated onboarding wrapper. The SECURITY DEFINER implementation is isolated in the non-exposed private schema and checks auth.uid().';
