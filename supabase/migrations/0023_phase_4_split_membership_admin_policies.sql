drop policy if exists "admins manage memberships" on public.organisation_memberships;
create policy organisation_membership_admin_insert on public.organisation_memberships
 for insert with check(private.has_org_role(organisation_id,array['owner','admin']));
create policy organisation_membership_admin_update on public.organisation_memberships
 for update using(private.has_org_role(organisation_id,array['owner','admin']))
 with check(private.has_org_role(organisation_id,array['owner','admin']));
create policy organisation_membership_admin_delete on public.organisation_memberships
 for delete using(private.has_org_role(organisation_id,array['owner','admin']));
